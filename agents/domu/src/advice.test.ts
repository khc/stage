import { expect, test } from "bun:test";

import { mergeAgentAdvice, validateAgentResponse } from "./advice";
import { assessmentOf } from "./assessment";
import type { HeatingAnalysis } from "./schemas";

const recommendation = { change: "Lower the curve", reason: "Flow is high", observe: "Room temp" };
const check = (name: string, status: "ok" | "warn" | "unknown") => ({
  name,
  status,
  source: "vaillant" as const,
  explanation: `${name} ${status}`,
});
const analysis: HeatingAnalysis = {
  circuits: [
    {
      circuitId: "s1:0",
      verdict: "needs-attention",
      checks: [check("heating-curve", "warn"), check("room-temperature", "ok")],
      missingInformation: ["Heat source"],
    },
    {
      circuitId: "s1:1",
      verdict: "ok",
      checks: [check("heating-curve", "ok")],
      missingInformation: [],
    },
  ],
};

test("assessmentOf follows the verdict and never judges performance", () => {
  expect(assessmentOf({ verdict: "ok" })).toEqual({
    configurationStatus: "ok",
    performanceStatus: "not-evaluated",
  });
  expect(assessmentOf({ verdict: "needs-attention" }).configurationStatus).toBe("needs-attention");
  expect(assessmentOf({ verdict: "not-enough-data" }).configurationStatus).toBe(
    "insufficient-data",
  );
});

test("merges the advice onto the deterministic analysis", () => {
  const response = mergeAgentAdvice(
    {
      circuits: [
        { circuitId: "s1:0", recommendation },
        { circuitId: "s1:1", recommendation: null },
      ],
    },
    analysis,
  );

  expect(response.circuits[0]).toEqual({
    ...analysis.circuits[0]!,
    configurationStatus: "needs-attention",
    performanceStatus: "not-evaluated",
    recommendation,
  });
  expect(response.circuits[1]?.recommendation).toBeNull();
});

test("rejects advice whose circuit count differs", () => {
  expect(() =>
    mergeAgentAdvice({ circuits: [{ circuitId: "s1:0", recommendation }] }, analysis),
  ).toThrow("circuit count");
});

test("rejects duplicate circuit IDs", () => {
  expect(() =>
    mergeAgentAdvice(
      {
        circuits: [
          { circuitId: "s1:0", recommendation },
          { circuitId: "s1:0", recommendation },
        ],
      },
      analysis,
    ),
  ).toThrow("circuit count");
});

test("rejects an unknown circuit ID", () => {
  expect(() =>
    mergeAgentAdvice(
      {
        circuits: [
          { circuitId: "s1:0", recommendation },
          { circuitId: "other", recommendation: null },
        ],
      },
      analysis,
    ),
  ).toThrow("circuit ID");
});

test("rejects advice that does not match the schema", () => {
  expect(() => mergeAgentAdvice({ circuits: [{ circuitId: "s1:0" }] }, analysis)).toThrow();
  expect(() => mergeAgentAdvice("nope", analysis)).toThrow();
});

test("rejects a recommendation on a circuit that does not need attention", () => {
  expect(() =>
    mergeAgentAdvice(
      {
        circuits: [
          { circuitId: "s1:0", recommendation: null },
          { circuitId: "s1:1", recommendation },
        ],
      },
      analysis,
    ),
  ).toThrow("without a warning verdict");
});

test("rejects a recommendation backed only by observation checks", () => {
  const observed: HeatingAnalysis = {
    circuits: [
      {
        circuitId: "s1:0",
        verdict: "needs-attention",
        checks: [check("room-temperature", "warn"), check("heating-curve", "ok")],
        missingInformation: [],
      },
    ],
  };

  expect(() =>
    mergeAgentAdvice({ circuits: [{ circuitId: "s1:0", recommendation }] }, observed),
  ).toThrow("observations alone");
});

test("accepts a recommendation backed by a warned room-control check", () => {
  const switchOn: HeatingAnalysis = {
    circuits: [
      {
        circuitId: "s1:0",
        verdict: "needs-attention",
        checks: [check("room-control", "warn"), check("heating-curve", "ok")],
        missingInformation: [],
      },
    ],
  };

  expect(
    mergeAgentAdvice({ circuits: [{ circuitId: "s1:0", recommendation }] }, switchOn).circuits[0]
      ?.recommendation,
  ).toEqual(recommendation);
});

test("uses performanceStatus from heatingPerformance and allows a recommendation backed by an eligibleCandidate", () => {
  const okConfig: HeatingAnalysis = {
    circuits: [
      {
        circuitId: "s1:0",
        verdict: "ok",
        checks: [check("heating-curve", "ok")],
        missingInformation: [],
      },
    ],
  };
  const perfNeedsAttention = {
    algorithmVersion: "1.0.0",
    windowFrom: "2026-12-01T00:00:00.000Z",
    windowTo: "2026-12-08T00:00:00.000Z",
    circuits: [
      {
        circuitId: "s1:0",
        status: "needs-attention" as const,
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
          flowTrackingErrorMeanC: -0.2,
          clampingFraction: 0,
          weatherSensitivityCPerC: -0.18,
          rooms: [],
          gasConsumption: null,
        },
        observations: ["Overheating in cold weather."],
        missingData: [],
        eligibleCandidate: {
          parameter: "heating-curve" as const,
          direction: "lower" as const,
          rationale: "Steep curve.",
          observationPlan: "Observe 7 days.",
        },
      },
    ],
  };

  const merged = mergeAgentAdvice(
    { circuits: [{ circuitId: "s1:0", recommendation }] },
    okConfig,
    perfNeedsAttention,
  );
  expect(merged.circuits[0]).toMatchObject({
    configurationStatus: "ok",
    performanceStatus: "needs-attention",
    recommendation,
  });

  // Without eligibleCandidate, a needs-attention performance (e.g. local outlier) still rejects global change.
  const withoutCandidate = {
    ...perfNeedsAttention,
    circuits: [{ ...perfNeedsAttention.circuits[0]!, eligibleCandidate: null }],
  };
  expect(() =>
    mergeAgentAdvice(
      { circuits: [{ circuitId: "s1:0", recommendation }] },
      okConfig,
      withoutCandidate,
    ),
  ).toThrow("without a warning verdict");
});

test("validateAgentResponse rejects a changed deterministic fact or explanation", () => {
  const tampered = {
    circuits: analysis.circuits.map((circuit) => ({
      ...circuit,
      ...assessmentOf(circuit),
      recommendation: null,
    })),
  };
  tampered.circuits[0]!.checks = [check("heating-curve", "ok")];
  expect(() => validateAgentResponse(tampered, analysis)).toThrow("changed deterministic");

  const reworded = {
    circuits: analysis.circuits.map((circuit) => ({
      ...circuit,
      ...assessmentOf(circuit),
      recommendation: null,
    })),
  };
  reworded.circuits[0]!.checks = [
    { ...analysis.circuits[0]!.checks[0]!, explanation: "Reworded." },
    analysis.circuits[0]!.checks[1]!,
  ];
  expect(() => validateAgentResponse(reworded, analysis)).toThrow("changed deterministic");
});
