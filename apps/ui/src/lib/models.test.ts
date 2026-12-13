import { describe, expect, test } from "bun:test";

import type { Provider } from "@/lib/api";

import {
  firstUsable,
  modelKey,
  modelOptions,
  needsSwitchConfirmation,
  pickedEffort,
  pickedModel,
  sameModel,
  supportsEffort,
  usableModel,
  withEffort,
} from "./models";

const express = {
  providerId: "5f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a10",
  name: "Express",
  kind: "google-express",
  enabled: true,
  hasApiKey: true,
  models: ["gemini-2.5-flash", "gemini-2.5-pro"],
  disabledModels: ["gemini-2.5-pro"],
  createdAt: 1,
  updatedAt: 1,
} as Provider;

// The same case table as packages/agents/src/model-ref.test.ts, for the UI's copy of the rule.
test("a model is offered only on an enabled provider of a runnable kind, in models and not disabled", () => {
  const offered = (provider: Provider, model = "gemini-2.5-flash") =>
    modelOptions([provider]).some((option) => option.ref.model === model);
  expect(offered(express)).toBe(true);
  expect(offered({ ...express, enabled: false })).toBe(false);
  expect(offered({ ...express, kind: "openai" })).toBe(true);
  expect(offered({ ...express, kind: "anthropic" as Provider["kind"] })).toBe(false);
  expect(offered(express, "gemini-2.5-pro")).toBe(false);
  expect(offered({ ...express, models: undefined })).toBe(false);
  expect(offered({ ...express, disabledModels: undefined }, "gemini-2.5-pro")).toBe(true);
});

test("options are labelled Provider · model and carry the ref", () => {
  const openrouter = {
    providerId: "6f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a11",
    name: "OpenRouter",
    kind: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    enabled: true,
    hasApiKey: true,
    models: ["openai/gpt-4o"],
    createdAt: 2,
    updatedAt: 2,
  } as Provider;
  expect(modelOptions([express, openrouter])).toEqual([
    {
      ref: { providerId: express.providerId, model: "gemini-2.5-flash" },
      label: "Express · gemini-2.5-flash",
      provider: "Express",
    },
    {
      ref: { providerId: openrouter.providerId, model: "openai/gpt-4o" },
      label: "OpenRouter · openai/gpt-4o",
      provider: "OpenRouter",
      supportsEffort: true,
    },
  ]);
  expect(modelOptions([])).toEqual([]);
});

test("a saved model is usable only while it is among the options", () => {
  const options = modelOptions([express]);
  const ref = { providerId: express.providerId, model: "gemini-2.5-flash" };
  expect(usableModel(options, ref)).toEqual(ref);
  expect(usableModel(options, { ...ref, model: "gemini-2.5-pro" })).toBeUndefined();
  expect(usableModel(options, undefined)).toBeUndefined();
});

test("two refs are the same model when provider and model match; no model equals no model", () => {
  const a = { providerId: "p", model: "m" };
  expect(sameModel(a, { ...a })).toBe(true);
  expect(sameModel(a, { ...a, model: "n" })).toBe(false);
  expect(sameModel(a, undefined)).toBe(false);
  expect(sameModel(undefined, undefined)).toBe(true);
});

test("switching asks only when the session has history and the model really changes", () => {
  const a = { providerId: "p", model: "a" };
  const b = { providerId: "p", model: "b" };
  expect(needsSwitchConfirmation(true, a, b)).toBe(true);
  expect(needsSwitchConfirmation(true, undefined, b)).toBe(true);
  expect(needsSwitchConfirmation(true, a, undefined)).toBe(true);
  expect(needsSwitchConfirmation(false, a, b)).toBe(false);
  expect(needsSwitchConfirmation(true, a, { ...a })).toBe(false);
  expect(needsSwitchConfirmation(true, undefined, undefined)).toBe(false);
});

test("a message box shows the user's pick for this chat, else the task default while it is usable", () => {
  const options = modelOptions([express]);
  const def = { providerId: express.providerId, model: "gemini-2.5-flash" };
  const other = { providerId: express.providerId, model: "gemini-2.5-pro" };
  expect(pickedModel(null, "t1", options, def)).toEqual(def);
  expect(pickedModel({ key: "t1", model: undefined }, "t1", options, def)).toBeUndefined();
  expect(pickedModel({ key: "t2", model: other }, "t1", options, def)).toEqual(def);
  expect(pickedModel({ key: "t1", model: other }, "t1", options, def)).toEqual(other);
  expect(pickedModel(null, "t1", options, other)).toBeUndefined();
  expect(pickedModel(null, "t1", [], def)).toBeUndefined();
});

test("the first usable model of a fallback chain is kept with its effort", () => {
  const options = modelOptions([express]);
  const flash = { providerId: express.providerId, model: "gemini-2.5-flash" };
  const off = {
    providerId: express.providerId,
    model: "gemini-2.5-pro",
    reasoningEffort: "low" as const,
  };
  expect(firstUsable(options, [off, { ...flash, reasoningEffort: "high" }])).toEqual({
    ...flash,
    reasoningEffort: "high",
  });
  expect(firstUsable(options, [undefined, flash])).toEqual(flash);
  expect(firstUsable(options, [off, undefined])).toBeUndefined();
});

describe("the reasoning effort of a message", () => {
  const openai = {
    providerId: "6f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a11",
    name: "OpenAI",
    kind: "openai",
    enabled: true,
    hasApiKey: true,
    models: ["gpt-6-luna"],
    createdAt: 2,
    updatedAt: 2,
  } as Provider;
  const options = modelOptions([express, openai]);
  const google = options[0]!.ref;
  const gpt = options[1]!.ref;

  test("only an openai model supports it; no model does not", () => {
    expect(supportsEffort(options, gpt)).toBe(true);
    expect(supportsEffort(options, google)).toBe(false);
    expect(supportsEffort(options, undefined)).toBe(false);
    expect(supportsEffort(options, { providerId: "gone", model: "m" })).toBe(false);
  });

  test("withEffort adds it to a model, and leaves the model's identity alone", () => {
    expect(withEffort(gpt, "high")).toEqual({ ...gpt, reasoningEffort: "high" });
    expect(withEffort(gpt, undefined)).toBe(gpt);
    expect(withEffort(undefined, "high")).toBeUndefined();
    expect(sameModel(withEffort(gpt, "high"), gpt)).toBe(true);
    expect(modelKey(withEffort(gpt, "high")!)).toBe(modelKey(gpt));
    expect(needsSwitchConfirmation(true, gpt, withEffort(gpt, "low"))).toBe(false);
  });

  test("the pick for this chat wins, even Default; else the fallback; none on a model without support", () => {
    expect(pickedEffort(null, "c", options, gpt, "low")).toBe("low");
    expect(pickedEffort({ key: "c", effort: "high" }, "c", options, gpt, "low")).toBe("high");
    expect(pickedEffort({ key: "c", effort: undefined }, "c", options, gpt, "low")).toBeUndefined();
    expect(pickedEffort({ key: "other", effort: "high" }, "c", options, gpt, "low")).toBe("low");
    expect(pickedEffort({ key: "c", effort: "high" }, "c", options, google, "low")).toBeUndefined();
    expect(pickedEffort({ key: "c", effort: "high" }, "c", options, undefined)).toBeUndefined();
    // Back on an openai model, the pick is still there.
    expect(pickedEffort({ key: "c", effort: "high" }, "c", options, gpt)).toBe("high");
  });
});
