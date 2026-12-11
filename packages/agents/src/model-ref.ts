import { z } from "zod";

import { reasoningEfforts } from "./reasoning-effort";

// The provider kinds a job can run: ADK has a model for each.
export const RUNNABLE_KINDS = ["google", "google-express", "openai"] as const;

// A model chosen on a saved provider; the choice carries ids only, never a key. A reasoning effort
// overrides the provider's own for an openai provider; the other kinds ignore it.
export const modelRefSchema = z.object({
  providerId: z.uuid(),
  model: z.string().trim().min(1).max(200),
  reasoningEffort: z.enum(reasoningEfforts).optional(),
});
export type ModelRef = z.infer<typeof modelRefSchema>;

// The A2A message metadata key under which the orchestrator names the model its run uses, so the
// gateway can run a delegated task on the same model.
export const A2A_MODEL_KEY = "stage:model";

// A model object does not know which saved provider it was built from; the run records that here,
// so code that only holds the model (the delegation tools) can name it again.
const refs = new WeakMap<object, ModelRef>();
export const tagModelRef = <T extends object>(llm: T, ref: ModelRef): T => {
  refs.set(llm, ref);
  return llm;
};
export const modelRefOf = (llm: object): ModelRef | undefined => refs.get(llm);

type SelectableProvider = {
  enabled: boolean;
  kind: string;
  models?: string[];
  disabledModels?: string[];
};

// A model can be used when its provider is enabled and runnable, and the model was added to the
// provider and not switched off.
export const isSelectableModel = (provider: SelectableProvider, model: string): boolean =>
  provider.enabled &&
  (RUNNABLE_KINDS as readonly string[]).includes(provider.kind) &&
  (provider.models ?? []).includes(model) &&
  !(provider.disabledModels ?? []).includes(model);
