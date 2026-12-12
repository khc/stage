import type { GraphqlClient } from "@stage/tools/graphql-query";
import { z } from "zod";

import type { HeatingAnalysis, HeatingAnalysisRequest } from "./schemas";

const query = `query HeatingAnalysis($systemId: ID!, $language: AnalystLanguage) {
  vaillant {
    system(id: $systemId) {
      id
      heatingAnalysis(language: $language) {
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
      system: z
        .object({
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
        })
        .nullable(),
    })
    .nullable(),
});

// The contract and the GraphQL schema spell the same values alike: `needs-attention` is `NEEDS_ATTENTION`.
const toContract = (value: string) => value.toLowerCase().replaceAll("_", "-");

export type GetHeatingAnalysisResult =
  | { analysis: HeatingAnalysis }
  | { error: string; errors?: { message: string; code?: string }[]; retryAfter?: string };

// The deterministic analysis of one system, computed and translated by domu; nothing is recomputed.
export const getHeatingAnalysis = async (
  client: GraphqlClient,
  { systemId, language }: HeatingAnalysisRequest,
): Promise<GetHeatingAnalysisResult> => {
  const variables: Record<string, unknown> = {
    systemId,
    ...(language && { language: language.toUpperCase() }),
  };
  const result = await client(query, variables);
  if (result.error)
    return { error: result.error, ...(result.retryAfter && { retryAfter: result.retryAfter }) };

  const answer = answerSchema.safeParse(result.data);
  if (!answer.success || !answer.data.vaillant)
    return {
      error: "heating_analysis_unavailable",
      ...(result.errors && { errors: result.errors }),
    };

  const { system } = answer.data.vaillant;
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
