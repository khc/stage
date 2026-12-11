import { expect, test } from "bun:test";

import {
  isSelectableModel,
  modelRefOf,
  modelRefSchema,
  RUNNABLE_KINDS,
  tagModelRef,
} from "./model-ref";

const provider = {
  enabled: true,
  kind: "google-express",
  models: ["gemini-2.5-flash", "gemini-2.5-pro"],
  disabledModels: ["gemini-2.5-pro"],
};

// The same case table lives in apps/ui/src/lib/models.test.ts for the UI's mirror of this rule.
test("a model is selectable only on an enabled provider of a runnable kind, in models and not disabled", () => {
  expect(isSelectableModel(provider, "gemini-2.5-flash")).toBe(true);
  expect(isSelectableModel({ ...provider, enabled: false }, "gemini-2.5-flash")).toBe(false);
  expect(isSelectableModel({ ...provider, kind: "openai" }, "gemini-2.5-flash")).toBe(true);
  expect(isSelectableModel({ ...provider, kind: "anthropic" }, "gemini-2.5-flash")).toBe(false);
  expect(isSelectableModel(provider, "gemini-9")).toBe(false);
  expect(isSelectableModel(provider, "gemini-2.5-pro")).toBe(false);
  expect(isSelectableModel({ enabled: true, kind: "google" }, "gemini-2.5-flash")).toBe(false);
  expect(isSelectableModel({ ...provider, disabledModels: undefined }, "gemini-2.5-pro")).toBe(
    true,
  );
});

test("google, google-express, and openai can run", () => {
  expect([...RUNNABLE_KINDS]).toEqual(["google", "google-express", "openai"]);
});

test("a model ref needs a provider uuid and a model name", () => {
  const providerId = "5f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a10";
  expect(modelRefSchema.safeParse({ providerId, model: "m" }).success).toBe(true);
  expect(modelRefSchema.safeParse({ providerId: "x", model: "m" }).success).toBe(false);
  expect(modelRefSchema.safeParse({ providerId, model: "  " }).success).toBe(false);
});

test("a model ref may carry a reasoning effort, which must be a known one", () => {
  const providerId = "5f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a10";
  const parse = (extra: object) => modelRefSchema.safeParse({ providerId, model: "m", ...extra });
  expect(parse({ reasoningEffort: "high" }).success).toBe(true);
  expect(parse({}).success).toBe(true);
  expect(parse({ reasoningEffort: "turbo" }).success).toBe(false);
  expect(parse({}).data).not.toHaveProperty("reasoningEffort");
});

test("a model remembers the ref it was tagged with, and an untagged one has none", () => {
  const providerId = "5f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a10";
  const llm = {};
  expect(modelRefOf(llm)).toBeUndefined();
  expect(tagModelRef(llm, { providerId, model: "m" })).toBe(llm);
  expect(modelRefOf(llm)).toEqual({ providerId, model: "m" });
});
