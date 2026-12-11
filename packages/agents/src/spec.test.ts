import { expect, test } from "bun:test";

import { LlmAgent } from "@google/adk";
import { z } from "zod";

import { agentNameSchema, checkInput, describeAgents, type AgentSpec } from "./spec";

const agent = new LlmAgent({
  name: "fake",
  model: "fake-model",
  description: "A fake.",
});
const text: AgentSpec = {
  agent,
  inputSchema: z.string().describe("Any text."),
  outputSchema: z.string(),
};
const structured: AgentSpec = {
  agent,
  inputSchema: z.object({ n: z.number() }),
  outputSchema: z.object({ ok: z.boolean() }),
};

test("describeAgents publishes JSON Schema without $schema", () => {
  expect(describeAgents({ text, structured })).toEqual([
    {
      name: "text",
      description: "A fake.",
      inputSchema: { type: "string", description: "Any text." },
      outputSchema: { type: "string" },
    },
    {
      name: "structured",
      description: "A fake.",
      inputSchema: {
        type: "object",
        properties: { n: { type: "number" } },
        required: ["n"],
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        properties: { ok: { type: "boolean" } },
        required: ["ok"],
        additionalProperties: false,
      },
    },
  ]);
});

test("describeAgents publishes an agent's display name only when it sets one", () => {
  const [named, plain] = describeAgents({
    named: { ...text, displayName: "Named agent" },
    plain: text,
  });
  expect(named).toMatchObject({ name: "named", displayName: "Named agent" });
  expect(plain).not.toHaveProperty("displayName");
  // An empty name is published as set, so registration can reject it.
  expect(describeAgents({ blank: { ...text, displayName: "" } })[0]).toHaveProperty(
    "displayName",
    "",
  );
});

test("checkInput accepts any text for free-text agents and validates JSON for structured ones", () => {
  expect(() => checkInput(text, "anything at all")).not.toThrow();
  expect(() => checkInput(structured, '{"n":1}')).not.toThrow();
  expect(() => checkInput(structured, "nope")).toThrow("must be JSON");
  expect(() => checkInput(structured, '{"n":"x"}')).toThrow("does not match");
});

test("agentNameSchema accepts lowercase kebab-case ADK names and rejects the rest", () => {
  for (const name of ["assistant", "haiku-poet", "a", "a1-b2"])
    expect(agentNameSchema.safeParse(name).success).toBe(true);
  for (const name of [
    "",
    "has space",
    "1abc",
    "-abc",
    "abc-",
    "_x",
    "a1-b_2",
    "Bad",
    "x".repeat(65),
  ])
    expect(agentNameSchema.safeParse(name).success).toBe(false);
});

test("describeAgents copies an agent's modes and leaves them out otherwise", () => {
  const [withModes, without] = describeAgents({
    withModes: { ...text, modes: ["quick", "workflow"] },
    without: text,
  });
  expect(withModes!.modes).toEqual(["quick", "workflow"]);
  expect(without).not.toHaveProperty("modes");
});
