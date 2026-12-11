import type { AssessmentStatus, HeatingAnalysis } from "./schemas";

type Verdict = HeatingAnalysis["circuits"][number]["verdict"];

const configuration: Record<Verdict, AssessmentStatus> = {
  ok: "ok",
  "needs-attention": "needs-attention",
  "not-enough-data": "insufficient-data",
};

// The configuration follows the static checks. No history is analysed, so performance is never
// judged: an OK configuration says nothing about comfort or an optimal curve.
export const assessmentOf = ({ verdict }: { verdict: Verdict }) =>
  ({ configurationStatus: configuration[verdict], performanceStatus: "not-evaluated" }) as const;
