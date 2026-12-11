import { expect, test } from "bun:test";

import { describeAgents } from "@stage/agents/spec";

import { agentSet } from "./agents";
import { heatingCurveAnalyst } from "./heating-curve-analyst";

test("the heating-curve analyst is the default and runs as a background job only", () => {
  expect(agentSet.defaultAgent).toBe("heating-curve-analyst");
  expect(agentSet.agents["heating-curve-analyst"]?.agent).toBe(heatingCurveAnalyst);
  expect(agentSet.agents["heating-curve-analyst"]?.modes).toEqual(["workflow"]);
});

test("the registry publishes the request and the merged response, not the model's advice", () => {
  const [info] = describeAgents(agentSet.agents);

  expect(info).toMatchObject({
    name: "heating-curve-analyst",
    inputSchema: { type: "object", required: ["systemId", "building"] },
    outputSchema: { type: "object", required: ["circuits"] },
    modes: ["workflow"],
  });
  expect(info?.description).toContain("heating-curve");
  expect(JSON.stringify(info?.outputSchema)).toContain("configurationStatus");
});
