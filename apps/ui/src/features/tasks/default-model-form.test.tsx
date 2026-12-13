import { expect, test } from "bun:test";

import type { Provider } from "@/lib/api";
import { renderWithApp } from "@/test-utils";

import { DefaultModelForm } from "./default-model-form";

const providerId = "6f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a11";
const openai = {
  providerId,
  name: "OpenAI",
  kind: "openai",
  enabled: true,
  hasApiKey: true,
  models: ["gpt-6-luna"],
  createdAt: 1,
  updatedAt: 1,
} as Provider;

const render = (defaultModel?: { providerId: string; model: string; reasoningEffort?: "xhigh" }) =>
  renderWithApp(<DefaultModelForm taskId="t1" defaultModel={defaultModel} />, [
    [["providers"], { providers: [openai] }],
  ]);

test("the form starts on the task's default model and its effort", async () => {
  const html = await render({ providerId, model: "gpt-6-luna", reasoningEffort: "xhigh" });
  expect(html).toContain("OpenAI · gpt-6-luna");
  expect(html).toContain("Extra high");
  expect(html).toContain("Save");
});

test("a task without a default model starts on Job default, with no effort to pick", async () => {
  const html = await render();
  expect(html).toContain("Job default");
  expect(html).not.toContain('aria-label="Reasoning effort"');
});
