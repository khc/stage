import type { AgentSet } from "@stage/agents/spec";

import { haikuAgent, haikuInput, haikuOutput } from "./haiku-agent";
import { limerickAgent, limerickInput, limerickOutput } from "./limerick-agent";

export const agentSet: AgentSet = {
  defaultAgent: haikuAgent.name,
  displayName: "Poets",
  agents: {
    [haikuAgent.name]: {
      agent: haikuAgent,
      displayName: "Haiku poet",
      inputSchema: haikuInput,
      outputSchema: haikuOutput,
      // Quick runs on the agent service, workflow runs as a job (`agent_service_apps` in infra).
      modes: ["quick", "workflow"],
    },
    [limerickAgent.name]: {
      agent: limerickAgent,
      displayName: "Limerick poet",
      inputSchema: limerickInput,
      outputSchema: limerickOutput,
      // Quick runs on the agent service, workflow runs as a job (`agent_service_apps` in infra).
      modes: ["quick", "workflow"],
    },
  },
};
