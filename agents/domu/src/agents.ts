import type { AgentSet } from "@stage/agents/spec";

import { heatingCurveAnalyst } from "./heating-curve-analyst";
import { heatingAnalysisRequestSchema, heatingCurveAnalystResponseSchema } from "./schemas";

export const agentSet: AgentSet = {
  defaultAgent: heatingCurveAnalyst.name,
  agents: {
    [heatingCurveAnalyst.name]: {
      agent: heatingCurveAnalyst,
      inputSchema: heatingAnalysisRequestSchema,
      // The merged response, not the model's advice: `afterAgentCallback` replaces the reply.
      outputSchema: heatingCurveAnalystResponseSchema,
      // A background run only: the analysis reads a live account and is not a quick answer.
      modes: ["workflow"],
    },
  },
};
