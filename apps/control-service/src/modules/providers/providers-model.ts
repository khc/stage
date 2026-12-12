import { reasoningEfforts } from "@stage/agents/reasoning-effort";
import { t } from "elysia";

// "google-express" is a Vertex AI express-mode key: generation only, no model-list API.
const providerKind = t.Union([
  t.Literal("google"),
  t.Literal("google-express"),
  t.Literal("openai"),
]);
const reasoningEffort = t.UnionEnum([...reasoningEfforts]);
export const MAX_MODEL_ID_LENGTH = 200;
export const MAX_PROVIDER_MODELS = 500;
const nonBlank = (maxLength: number) =>
  t.String({ pattern: "^[^\\x00-\\x1f\\x7f]*\\S[^\\x00-\\x1f\\x7f]*$", maxLength });

const modelList = t.Array(nonBlank(MAX_MODEL_ID_LENGTH), { maxItems: MAX_PROVIDER_MODELS });

export const ProvidersModel = {
  kind: providerKind,
  params: t.Object({ providerId: t.String({ format: "uuid" }) }),
  createBody: t.Object({
    name: nonBlank(200),
    kind: providerKind,
    apiKey: t.Optional(nonBlank(1000)),
    baseUrl: t.Optional(nonBlank(500)),
    defaultModel: t.Optional(nonBlank(MAX_MODEL_ID_LENGTH)),
    models: t.Optional(modelList),
    // Models in `models` that are switched off; absent means every model is enabled.
    disabledModels: t.Optional(modelList),
    // Sent as the reasoning effort (`reasoning.effort` or `reasoning_effort`) by OpenAI providers; absent means the model's own default.
    reasoningEffort: t.Optional(reasoningEffort),
    enabled: t.Optional(t.Boolean()),
  }),
  updateBody: t.Object({
    name: t.Optional(nonBlank(200)),
    kind: t.Optional(providerKind),
    apiKey: t.Optional(t.Union([nonBlank(1000), t.Null()])),
    baseUrl: t.Optional(t.Union([nonBlank(500), t.Null()])),
    defaultModel: t.Optional(t.Union([nonBlank(MAX_MODEL_ID_LENGTH), t.Null()])),
    models: t.Optional(t.Union([modelList, t.Null()])),
    disabledModels: t.Optional(t.Union([modelList, t.Null()])),
    reasoningEffort: t.Optional(t.Union([reasoningEffort, t.Null()])),
    enabled: t.Optional(t.Boolean()),
  }),
  fetchModelsBody: t.Object({
    kind: providerKind,
    providerId: t.Optional(t.String({ format: "uuid" })),
    apiKey: t.Optional(nonBlank(1000)),
    baseUrl: t.Optional(t.Union([nonBlank(500), t.Null()])),
  }),
  modelsResponse: t.Object({
    models: t.Array(t.String()),
  }),
  // Response shape: apiKey is write-only and never serialized out of the service.
  provider: t.Object({
    providerId: t.String({ format: "uuid" }),
    name: t.String(),
    kind: providerKind,
    baseUrl: t.Optional(t.String()),
    defaultModel: t.Optional(t.String()),
    models: t.Optional(t.Array(t.String())),
    disabledModels: t.Optional(t.Array(t.String())),
    reasoningEffort: t.Optional(reasoningEffort),
    enabled: t.Boolean(),
    hasApiKey: t.Boolean(),
    apiKeyHint: t.Optional(t.String()),
    createdAt: t.Number(),
    updatedAt: t.Number(),
  }),
} as const;

export type ProvidersModel = {
  [K in keyof typeof ProvidersModel]: (typeof ProvidersModel)[K]["static"];
};
export type ProviderKind = ProvidersModel["kind"];
export type ProviderSummary = ProvidersModel["provider"];
