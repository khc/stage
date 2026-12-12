import { assessmentOf } from "./assessment";
import {
  heatingCurveAnalystAdviceSchema,
  heatingCurveAnalystResponseSchema,
  type HeatingAnalysis,
  type HeatingCircuitPerformance,
  type HeatingCurveAnalystResponse,
  type HeatingPerformanceAnalysis,
} from "./schemas";

// The static checks a configuration recommendation may rest on; single-snapshot room/clamping observations never justify a change.
const decidingChecks = new Set([
  "heating-curve",
  "flow-limits",
  "heating-off-temperature",
  "room-control",
]);

const hasWarnedDecidingCheck = (circuit: HeatingAnalysis["circuits"][number]) =>
  circuit.checks.some((check) => check.status === "warn" && decidingChecks.has(check.name));

const hasEligiblePerformanceCandidate = (performance?: HeatingCircuitPerformance) =>
  performance?.status === "needs-attention" && performance.eligibleCandidate !== null;

export const validateAgentResponse = (
  raw: unknown,
  analysis: HeatingAnalysis,
  performance?: HeatingPerformanceAnalysis,
): HeatingCurveAnalystResponse => {
  const response = heatingCurveAnalystResponseSchema.parse(raw);
  const perfById = new Map(performance?.circuits.map((entry) => [entry.circuitId, entry]) ?? []);
  if (response.circuits.length !== analysis.circuits.length)
    throw new Error("Agent circuit count differs from the deterministic analysis.");
  for (const [index, circuit] of analysis.circuits.entries()) {
    const actual = response.circuits[index];
    const perf = perfById.get(circuit.circuitId);
    const expectedAssessment = assessmentOf(circuit, perf);
    if (
      !actual ||
      actual.circuitId !== circuit.circuitId ||
      actual.verdict !== circuit.verdict ||
      JSON.stringify(actual.checks) !== JSON.stringify(circuit.checks) ||
      JSON.stringify(actual.missingInformation) !== JSON.stringify(circuit.missingInformation) ||
      actual.configurationStatus !== expectedAssessment.configurationStatus ||
      actual.performanceStatus !== expectedAssessment.performanceStatus
    )
      throw new Error("Agent changed deterministic heating analysis facts.");
    const perfEligible = hasEligiblePerformanceCandidate(perf);
    if (actual.recommendation && !perfEligible) {
      if (circuit.verdict !== "needs-attention")
        throw new Error("Agent recommended a change without a warning verdict.");
      if (!hasWarnedDecidingCheck(circuit))
        throw new Error("Agent recommended a change from observations alone.");
    }
  }
  return response;
};

export const mergeAgentAdvice = (
  raw: unknown,
  analysis: HeatingAnalysis,
  performance?: HeatingPerformanceAnalysis,
): HeatingCurveAnalystResponse => {
  const advice = heatingCurveAnalystAdviceSchema.parse(raw);
  const byId = new Map(advice.circuits.map((entry) => [entry.circuitId, entry]));
  const perfById = new Map(performance?.circuits.map((entry) => [entry.circuitId, entry]) ?? []);
  if (advice.circuits.length !== analysis.circuits.length || byId.size !== analysis.circuits.length)
    throw new Error("Agent circuit count differs from the deterministic analysis.");
  return validateAgentResponse(
    {
      circuits: analysis.circuits.map((circuit) => {
        const entry = byId.get(circuit.circuitId);
        if (!entry) throw new Error("Agent circuit ID differs from the deterministic analysis.");
        return {
          ...circuit,
          ...assessmentOf(circuit, perfById.get(circuit.circuitId)),
          recommendation: entry.recommendation,
        };
      }),
    },
    analysis,
    performance,
  );
};
