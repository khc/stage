import { expect, test } from "bun:test";

import type { Context } from "@google/adk";
import { createGraphqlClient, type GraphqlClient } from "@stage/tools/graphql-query";

import { createGetHeatingAnalysisTool, getHeatingAnalysis } from "./get-heating-analysis";
import { heatingAnalysisSchema } from "./schemas";

const circuit = {
  circuitId: "s1:0",
  verdict: "NEEDS_ATTENTION",
  checks: [
    {
      name: "heating-curve",
      status: "WARN",
      value: "1.6",
      source: "HEURISTIC",
      explanation: "The curve is steep.",
    },
    { name: "clamping", status: "UNKNOWN", value: null, source: "VAILLANT", explanation: "n/a" },
  ],
  missingInformation: ["The heat source"],
};
const answer = (system: unknown) => ({ data: { vaillant: { system } } });
const system = (id: string) => ({ id, heatingAnalysis: { circuits: [circuit] } });
const request = { systemId: "s1" };

test("queries one system with language and maps the analysis back to the contract", async () => {
  const calls: { query: string; variables?: Record<string, unknown> }[] = [];
  const client: GraphqlClient = async (query, variables) => {
    calls.push({ query, variables });
    return answer(system("s1"));
  };

  const result = await getHeatingAnalysis(client, { systemId: "s1", language: "pl" });

  expect(calls[0]?.variables).toEqual({ systemId: "s1", language: "PL" });
  expect(calls[0]?.query).toContain("system(id: $systemId)");
  expect(calls[0]?.query).toContain("heatingAnalysis(language: $language)");
  expect(result).toEqual({
    analysis: {
      circuits: [
        {
          circuitId: "s1:0",
          verdict: "needs-attention",
          checks: [
            {
              name: "heating-curve",
              status: "warn",
              value: "1.6",
              source: "heuristic",
              explanation: "The curve is steep.",
            },
            { name: "clamping", status: "unknown", source: "vaillant", explanation: "n/a" },
          ],
          missingInformation: ["The heat source"],
        },
      ],
    },
  });
  expect("analysis" in result && heatingAnalysisSchema.safeParse(result.analysis).success).toBe(
    true,
  );
});

test("reports a system the account does not have", async () => {
  const client: GraphqlClient = async () => answer(null);

  expect(await getHeatingAnalysis(client, request)).toEqual({
    error: "heating_system_not_found",
  });
});

test("passes on a client error and the provider errors of a failed read", async () => {
  expect(
    await getHeatingAnalysis(async () => ({ error: "graphql_unauthorized" }), request),
  ).toEqual({ error: "graphql_unauthorized" });
  expect(
    await getHeatingAnalysis(
      async () => ({
        data: { vaillant: null },
        errors: [{ message: "Not connected", code: "NOT_CONNECTED" }],
      }),
      request,
    ),
  ).toEqual({
    error: "heating_analysis_unavailable",
    errors: [{ message: "Not connected", code: "NOT_CONNECTED" }],
  });
  expect(await getHeatingAnalysis(async () => ({ data: { surprise: true } }), request)).toEqual({
    error: "heating_analysis_unavailable",
  });
});

test("the tool reads the request from the message and keeps the outcome for the merge", async () => {
  const stored = new Map<string, unknown>();
  const context = {
    invocationId: "inv-1",
    userContent: { role: "user", parts: [{ text: JSON.stringify(request) }] },
    state: { set: (key: string, value: unknown) => stored.set(key, value) },
  };
  const tool = createGetHeatingAnalysisTool(async () => answer(system("s1")));

  const result = await tool.runAsync({ args: {}, toolContext: context as unknown as Context });

  expect(heatingAnalysisSchema.safeParse(result).success).toBe(true);
  expect(stored.get("heatingAnalysis")).toEqual({
    invocationId: "inv-1",
    result: { analysis: result },
  });
});

test("the bearer key never reaches the tool result, whatever fails", async () => {
  const key = "k".repeat(40);
  const failures = [
    async () => {
      throw new Error(`connect failed for ${key}`);
    },
    async () => new Response(`denied ${key}`, { status: 401 }),
    async () => new Response(`boom ${key}`, { status: 500 }),
    async () => Response.json({ data: { vaillant: null }, errors: [{ message: "bad" }] }),
  ];

  for (const fetchGraphql of failures) {
    const client = createGraphqlClient({
      getEndpoint: () => "https://domu.example.com/api/graphql",
      getHeaders: () => ({ authorization: `Bearer ${key}` }),
      fetchGraphql,
    });
    expect(JSON.stringify(await getHeatingAnalysis(client, request))).not.toContain(key);
  }
});
