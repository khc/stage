import { expect, test } from "bun:test";

import { describeAgents } from "@stage/agents/spec";

import { agentSet } from "./agents";
import { heatingCurveAnalyst } from "./heating-curve-analyst";
import { homeAssistant } from "./home-assistant";

test("the heating-curve analyst is the default and runs as a background job only", () => {
  expect(agentSet.defaultAgent).toBe("heating-curve-analyst");
  expect(agentSet.agents["heating-curve-analyst"]?.agent).toBe(heatingCurveAnalyst);
  expect(agentSet.agents["heating-curve-analyst"]?.modes).toEqual(["workflow"]);
});

test("the registry publishes the request and the merged response, not the model's advice", () => {
  const [info] = describeAgents(agentSet.agents);

  expect(info).toMatchObject({
    name: "heating-curve-analyst",
    inputSchema: { type: "object", required: ["systemId"] },
    outputSchema: { type: "object", required: ["circuits"] },
    modes: ["workflow"],
  });
  expect(info?.description).toContain("heating-curve");
  expect(JSON.stringify(info?.outputSchema)).toContain("configurationStatus");
});

test("the home assistant is a free-text chat agent that runs on the quick service", () => {
  const info = describeAgents(agentSet.agents).find(({ name }) => name === "home-assistant");

  expect(agentSet.agents["home-assistant"]?.agent).toBe(homeAssistant);
  expect(info).toMatchObject({
    inputSchema: { type: "string" },
    outputSchema: { type: "string" },
    modes: ["quick"],
  });
  expect(info?.description).toContain("home");
});
