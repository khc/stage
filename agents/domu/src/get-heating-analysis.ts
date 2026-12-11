import { FunctionTool } from "@google/adk";
import type { GraphqlClient } from "@stage/tools/graphql-query";
import { z } from "zod";

import { requestOf } from "./heating-request";
import {
  heatingAnalysisSchema,
  type HeatingAnalysis,
  type HeatingAnalysisRequest,
} from "./schemas";

// The session-state key under which the tool leaves its outcome for the merge after the run. The
// outcome carries the invocation, so a later turn of the same session never merges an earlier one.
export const heatingAnalysisStateKey = "heatingAnalysis";

const outcomeSchema = z.object({
  invocationId: z.string(),
  result: z.union([
    z.object({ analysis: heatingAnalysisSchema }),
    z.object({ error: z.string() }).passthrough(),
  ]),
});

// What the tool read in this invocation: the analysis, or why there is none; undefined if it did not run.
export const outcomeOf = (state: unknown, invocationId: string) => {
  const outcome = outcomeSchema.safeParse(state);
  return outcome.success && outcome.data.invocationId === invocationId
    ? outcome.data.result
    : undefined;
};

const query = `query ($building: HeatingBuildingInput) {
  vaillant {
    systems {
      id
      heatingAnalysis(building: $building) {
        circuits {
          circuitId
          verdict
          checks { name status value source explanation }
          missingInformation
        }
      }
    }
  }
}`;

const answerSchema = z.object({
  vaillant: z
    .object({
      systems: z.array(
        z.object({
          id: z.string(),
          heatingAnalysis: z
            .object({
              circuits: z.array(
                z.object({
                  circuitId: z.string(),
                  verdict: z.enum(["OK", "NEEDS_ATTENTION", "NOT_ENOUGH_DATA"]),
                  checks: z.array(
                    z.object({
                      name: z.string(),
                      status: z.enum(["OK", "WARN", "UNKNOWN"]),
                      value: z.string().nullish(),
                      source: z.enum(["VAILLANT", "THIRD_PARTY", "HEURISTIC"]),
                      explanation: z.string(),
                    }),
                  ),
                  missingInformation: z.array(z.string()),
                }),
              ),
            })
            .nullable(),
        }),
      ),
    })
    .nullable(),
});

// The contract and the GraphQL schema spell the same values alike: `heat-pump` is `HEAT_PUMP`,
// `needs-attention` is `NEEDS_ATTENTION`.
const toGraphql = (value: string) => value.toUpperCase().replaceAll("-", "_");
const toContract = (value: string) => value.toLowerCase().replaceAll("_", "-");

const toGraphqlBuilding = (building: HeatingAnalysisRequest["building"]) =>
  Object.fromEntries(
    Object.entries(building).map(([key, value]) => [
      key,
      typeof value === "string" ? toGraphql(value) : value,
    ]),
  );

export type GetHeatingAnalysisResult =
  | { analysis: HeatingAnalysis }
  | { error: string; errors?: { message: string; code?: string }[]; retryAfter?: string };

// The deterministic analysis of one system, computed by domu and read here; nothing is recomputed.
export const getHeatingAnalysis = async (
  client: GraphqlClient,
  { systemId, building }: HeatingAnalysisRequest,
): Promise<GetHeatingAnalysisResult> => {
  const result = await client(query, { building: toGraphqlBuilding(building) });
  if (result.error)
    return { error: result.error, ...(result.retryAfter && { retryAfter: result.retryAfter }) };

  const answer = answerSchema.safeParse(result.data);
  if (!answer.success || !answer.data.vaillant)
    return {
      error: "heating_analysis_unavailable",
      ...(result.errors && { errors: result.errors }),
    };

  const system = answer.data.vaillant.systems.find(({ id }) => id === systemId);
  if (!system) return { error: "heating_system_not_found" };
  if (!system.heatingAnalysis)
    return {
      error: "heating_analysis_unavailable",
      ...(result.errors && { errors: result.errors }),
    };

  return {
    analysis: {
      circuits: system.heatingAnalysis.circuits.map((circuit) => ({
        circuitId: circuit.circuitId,
        verdict: toContract(circuit.verdict) as HeatingAnalysis["circuits"][number]["verdict"],
        checks: circuit.checks.map((check) => ({
          name: check.name,
          status: toContract(check.status) as "ok" | "warn" | "unknown",
          ...(check.value != null && { value: check.value }),
          source: toContract(check.source) as "vaillant" | "third-party" | "heuristic",
          explanation: check.explanation,
        })),
        missingInformation: circuit.missingInformation,
      })),
    },
  };
};

export const createGetHeatingAnalysisTool = (client: GraphqlClient) =>
  new FunctionTool({
    name: "get_heating_analysis",
    description:
      "Reads the deterministic heating-curve analysis of the Vaillant system named in the message from the household server: per circuit a verdict, the checks and the missing information. Takes no arguments: it uses the system ID and building facts of the message. Read-only; it never changes a setting.",
    execute: async (_args, context) => {
      const request = requestOf(context);
      const result: GetHeatingAnalysisResult = request
        ? await getHeatingAnalysis(client, request)
        : { error: "heating_request_invalid" };
      if (context)
        context.state.set(heatingAnalysisStateKey, { invocationId: context.invocationId, result });
      return "analysis" in result ? result.analysis : result;
    },
  });
