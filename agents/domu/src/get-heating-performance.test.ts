import { expect, test } from "bun:test";

import type { GraphqlClient } from "@stage/tools/graphql-query";

import { getHeatingPerformance } from "./get-heating-performance";
import { heatingPerformanceAnalysisSchema } from "./schemas";

const perfPayload = {
  algorithmVersion: "1.0.0",
  windowFrom: "2026-12-01T00:00:00.000Z",
  windowTo: "2026-12-08T00:00:00.000Z",
  circuits: [
    {
      circuitId: "s1:0",
      status: "NEEDS_ATTENTION",
      metrics: {
        sampleCount: 30,
        windowHours: 168,
        outdoorMinC: -5,
        outdoorMaxC: 6,
        outdoorSpreadC: 11,
        heatingActiveFraction: 1,
        settingsStable: true,
        roomErrorMeanC: 1.4,
        roomErrorMedianC: 1.4,
        withinComfortBandFraction: 0.1,
        flowTrackingErrorMeanC: -0.3,
        clampingFraction: 0,
        weatherSensitivityCPerC: -0.18,
        rooms: [
          {
            room: "Korytarz",
            source: "VAILLANT",
            sampleCount: 30,
            meanErrorC: 1.4,
            medianErrorC: 1.4,
            minErrorC: 0.4,
            maxErrorC: 2.3,
            withinComfortBandFraction: 0.1,
          },
        ],
        gasConsumption: {
          readingCount: 2,
          spanDays: 7,
          totalM3: 56,
          m3PerDay: 8,
          m3PerHeatingDegreeDay: 0.5,
        },
      },
      observations: ["Rooms averaged +1.4 °C above setpoint."],
      missingData: [],
      eligibleCandidate: {
        parameter: "HEATING_CURVE",
        direction: "LOWER",
        rationale: "Steep curve.",
        observationPlan: "Observe 7 days.",
      },
    },
  ],
};

test("queries heatingPerformance with language and maps enums to the contract", async () => {
  const calls: { query: string; variables?: Record<string, unknown> }[] = [];
  const client: GraphqlClient = async (query, variables) => {
    calls.push({ query, variables });
    return { data: { vaillant: { system: { id: "s1", heatingPerformance: perfPayload } } } };
  };

  const result = await getHeatingPerformance(client, { systemId: "s1", language: "pl" });

  expect(calls[0]?.variables).toEqual({ systemId: "s1", language: "PL" });
  expect("performance" in result).toBe(true);
  if ("performance" in result) {
    expect(heatingPerformanceAnalysisSchema.parse(result.performance).circuits[0]).toMatchObject({
      circuitId: "s1:0",
      status: "needs-attention",
      eligibleCandidate: { parameter: "heating-curve", direction: "lower" },
    });
  }
});

test("returns an error when client fails or performance payload is unavailable", async () => {
  expect(
    await getHeatingPerformance(async () => ({ error: "graphql_unavailable" }), { systemId: "s1" }),
  ).toEqual({ error: "graphql_unavailable" });
  expect(
    await getHeatingPerformance(async () => ({ error: "graphql_rate_limited", retryAfter: "60" }), {
      systemId: "s1",
    }),
  ).toEqual({ error: "graphql_rate_limited", retryAfter: "60" });
  expect(
    await getHeatingPerformance(
      async () => ({
        data: { vaillant: { system: null } },
        errors: [{ message: "Not connected", code: "NOT_CONNECTED" }],
      }),
      { systemId: "s1" },
    ),
  ).toEqual({
    error: "heating_performance_unavailable",
    errors: [{ message: "Not connected", code: "NOT_CONNECTED" }],
  });
});
