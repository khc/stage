import { assessmentOf } from "./assessment";
import {
  heatingCurveAnalystAdviceSchema,
  heatingCurveAnalystResponseSchema,
  type HeatingAnalysis,
  type HeatingCurveAnalystResponse,
} from "./schemas";

// The checks a recommendation may rest on; the room and clamping observations never justify a change.
const decidingChecks = ["heating-curve", "flow-limits", "heating-off-temperature"];

const hasWarnedDecidingCheck = (circuit: HeatingAnalysis["circuits"][number]) =>
  circuit.checks.some((check) => check.status === "warn" && decidingChecks.includes(check.name));

const withoutExplanations = (checks: HeatingAnalysis["circuits"][number]["checks"]) =>
  checks.map((check) => ({ ...check, explanation: "" }));

const numbersOf = (text: string) =>
  (text.match(/\d+(?:[.,]\d+)?/g) ?? [])
    .map((number) => number.replace(",", "."))
    .sort()
    .join(" ");

// The translated explanations, one per check in order. A translation that drops or changes a number,
// or a list of the wrong length, leaves the original text.
const translate = (
  checks: HeatingAnalysis["circuits"][number]["checks"],
  explanations: string[] | undefined,
) =>
  explanations?.length === checks.length
    ? checks.map((check, index) => {
        const explanation = explanations[index] ?? check.explanation;
        return numbersOf(explanation) === numbersOf(check.explanation)
          ? { ...check, explanation }
          : check;
      })
    : checks;

export const validateAgentResponse = (
  raw: unknown,
  analysis: HeatingAnalysis,
): HeatingCurveAnalystResponse => {
  const response = heatingCurveAnalystResponseSchema.parse(raw);
  if (response.circuits.length !== analysis.circuits.length)
    throw new Error("Agent circuit count differs from the deterministic analysis.");
  for (const [index, circuit] of analysis.circuits.entries()) {
    const actual = response.circuits[index];
    if (
      !actual ||
      actual.circuitId !== circuit.circuitId ||
      actual.verdict !== circuit.verdict ||
      JSON.stringify(withoutExplanations(actual.checks)) !==
        JSON.stringify(withoutExplanations(circuit.checks)) ||
      JSON.stringify(actual.missingInformation) !== JSON.stringify(circuit.missingInformation) ||
      actual.configurationStatus !== assessmentOf(circuit).configurationStatus ||
      actual.performanceStatus !== assessmentOf(circuit).performanceStatus
    )
      throw new Error("Agent changed deterministic heating analysis facts.");
    if (actual.recommendation && circuit.verdict !== "needs-attention")
      throw new Error("Agent recommended a change without a warning verdict.");
    if (actual.recommendation && !hasWarnedDecidingCheck(circuit))
      throw new Error("Agent recommended a change from observations alone.");
  }
  return response;
};

export const mergeAgentAdvice = (
  raw: unknown,
  analysis: HeatingAnalysis,
): HeatingCurveAnalystResponse => {
  const advice = heatingCurveAnalystAdviceSchema.parse(raw);
  const byId = new Map(advice.circuits.map((entry) => [entry.circuitId, entry]));
  if (advice.circuits.length !== analysis.circuits.length || byId.size !== analysis.circuits.length)
    throw new Error("Agent circuit count differs from the deterministic analysis.");
  return validateAgentResponse(
    {
      circuits: analysis.circuits.map((circuit) => {
        const entry = byId.get(circuit.circuitId);
        if (!entry) throw new Error("Agent circuit ID differs from the deterministic analysis.");
        return {
          ...circuit,
          checks: translate(circuit.checks, entry.explanations),
          ...assessmentOf(circuit),
          recommendation: entry.recommendation,
        };
      }),
    },
    analysis,
  );
};
