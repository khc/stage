import type { AssessmentStatus, HeatingAnalysis, HeatingCircuitPerformance } from "./schemas";

type Verdict = HeatingAnalysis["circuits"][number]["verdict"];

const configuration: Record<Verdict, AssessmentStatus> = {
  ok: "ok",
  "needs-attention": "needs-attention",
  "not-enough-data": "insufficient-data",
};

// Configuration follows the static checks; performance follows domu's multi-day heatingPerformance
// analysis when available, falling back to `not-evaluated` when no history has been evaluated.
export const assessmentOf = (
  { verdict }: { verdict: Verdict },
  performance?: Pick<HeatingCircuitPerformance, "status">,
) =>
  ({
    configurationStatus: configuration[verdict],
    performanceStatus: performance?.status ?? "not-evaluated",
  }) as const;
