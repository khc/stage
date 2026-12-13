import type { ModelRef, Provider } from "@/lib/api";
import type { Effort } from "@/lib/reasoning-effort";

// The provider kinds a job can run; the same list as RUNNABLE_KINDS in packages/agents/src/model-ref.ts
// (the UI has no dependency on that package), checked by the same case table in models.test.ts.
const RUNNABLE_KINDS = new Set(["google", "google-express", "openai"]);

// `supportsEffort`: the provider takes a reasoning effort per message (openai providers).
// `provider` is the provider's name, which the pickers group by; `label` is "Provider · model".
export type ModelOption = { ref: ModelRef; label: string; provider: string; supportsEffort?: true };

const isSelectable = (provider: Provider, model: string) =>
  provider.enabled &&
  RUNNABLE_KINDS.has(provider.kind) &&
  (provider.models ?? []).includes(model) &&
  !(provider.disabledModels ?? []).includes(model);

// The models a message or a task can be given: those the Providers settings leave switched on.
export const modelOptions = (providers: Provider[]): ModelOption[] =>
  providers.flatMap((provider) =>
    (provider.models ?? [])
      .filter((model) => isSelectable(provider, model))
      .map((model) => ({
        ref: { providerId: provider.providerId, model },
        label: `${provider.name} · ${model}`,
        provider: provider.name,
        supportsEffort: provider.kind === "openai" ? (true as const) : undefined,
      })),
  );

// No model on both sides is the same choice: the job default.
export const sameModel = (a?: ModelRef, b?: ModelRef) =>
  a?.providerId === b?.providerId && a?.model === b?.model;

export const modelKey = (ref: ModelRef) => JSON.stringify([ref.providerId, ref.model]);

// A saved model, if it can still be chosen; a default whose provider was disabled or deleted is dropped.
export const usableModel = (options: ModelOption[], ref?: ModelRef): ModelRef | undefined =>
  options.find((option) => sameModel(option.ref, ref))?.ref;

// The first model of a fallback chain that is still offered, as saved: its effort is kept.
export const firstUsable = (
  options: ModelOption[],
  refs: (ModelRef | undefined)[],
): ModelRef | undefined => refs.find((ref) => !!usableModel(options, ref));

// Changing the model of a session that already has messages re-sends the whole conversation to
// another model, so the user is asked first.
export const needsSwitchConfirmation = (hasHistory: boolean, current?: ModelRef, next?: ModelRef) =>
  hasHistory && !sameModel(current, next);

// What a user picked in a message box, for the chat or task it was picked in (`key`).
export type ModelPick = { key: string; model?: ModelRef };

// The model shown in a message box: the user's pick for this chat or task, else the task's default
// while it is still usable. Derived on render, so it follows the task and the providers as they load.
export const pickedModel = (
  pick: ModelPick | null,
  key: string,
  options: ModelOption[],
  defaultModel?: ModelRef,
): ModelRef | undefined => (pick?.key === key ? pick.model : usableModel(options, defaultModel));

// Whether the chosen model takes a reasoning effort with the message.
export const supportsEffort = (options: ModelOption[], model?: ModelRef): boolean =>
  !!model && options.some((option) => option.supportsEffort && sameModel(option.ref, model));

// The model with the effort chosen for it. The effort is no part of the model's identity: `sameModel`
// and `modelKey` ignore it, so changing only the effort never asks to switch models.
export const withEffort = (model?: ModelRef, effort?: Effort): ModelRef | undefined =>
  model && effort ? { ...model, reasoningEffort: effort } : model;

// What a user picked in a message box; `effort` undefined is the choice Default.
export type EffortPick = { key: string; effort?: Effort };

// The effort shown in a message box: the user's pick for this chat or task, else the fallback (the
// task's last one, or the last pick of a new chat). None for a model that takes no effort. Derived on
// render, so a pick survives a switch to another kind of model and back.
export const pickedEffort = (
  pick: EffortPick | null,
  key: string,
  options: ModelOption[],
  model?: ModelRef,
  fallback?: Effort,
): Effort | undefined =>
  supportsEffort(options, model) ? (pick?.key === key ? pick.effort : fallback) : undefined;
