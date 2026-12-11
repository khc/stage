import type { AgentSet } from "@stage/agents/spec";
import { z } from "zod";

import { heatingCurveAnalyst } from "./heating-curve-analyst";
import { homeAssistant } from "./home-assistant";
import { heatingAnalysisRequestSchema, heatingCurveAnalystResponseSchema } from "./schemas";

export const agentSet: AgentSet = {
  defaultAgent: heatingCurveAnalyst.name,
  displayName: "DOMU",
  agents: {
    [heatingCurveAnalyst.name]: {
      agent: heatingCurveAnalyst,
      displayName: "Heating curve analyst",
      inputSchema: heatingAnalysisRequestSchema,
      // The merged response, not the model's advice: `afterAgentCallback` replaces the reply.
      outputSchema: heatingCurveAnalystResponseSchema,
      // A background run only: the analysis reads a live account and is not a quick answer.
      modes: ["workflow"],
    },
    [homeAssistant.name]: {
      agent: homeAssistant,
      displayName: "Home assistant",
      // A chat: any message in, free text out, answered while the caller waits.
      inputSchema: z.string(),
      outputSchema: z.string(),
      modes: ["quick"],
    },
  },
};
