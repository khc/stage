import { useState } from "react";

import { ModelPicker } from "@/features/models/model-picker";
import { ReasoningEffortPicker } from "@/features/models/reasoning-effort-picker";
import type { ModelRef } from "@/lib/api";
import {
  firstUsable,
  modelOptions,
  pickedEffort,
  pickedModel,
  supportsEffort,
  withEffort,
  type EffortPick,
  type ModelPick,
} from "@/lib/models";
import { useProviders } from "@/lib/queries";
import type { Effort } from "@/lib/reasoning-effort";

export type ModelChoice = ReturnType<typeof useModelChoice>;

// The model and reasoning effort picked in one place (`key`, a task or a session). Until the user
// picks, it shows the first of `fallbacks` that is still offered, with that one's effort.
export function useModelChoice(key: string, fallbacks: (ModelRef | undefined)[]) {
  const options = modelOptions(useProviders().data?.providers ?? []);
  const [modelPick, setModelPick] = useState<ModelPick | null>(null);
  const [effortPick, setEffortPick] = useState<EffortPick | null>(null);
  const fallback = firstUsable(options, fallbacks);
  const model = pickedModel(modelPick, key, options, fallback);
  const effort = pickedEffort(effortPick, key, options, model, fallback?.reasoningEffort);
  return {
    options,
    model,
    effort,
    // What a run is sent: the model with its effort, or none for the default.
    ref: withEffort(model, effort),
    setModel: (next?: ModelRef) => setModelPick({ key, model: next }),
    setEffort: (next?: Effort) => setEffortPick({ key, effort: next }),
  };
}

// The compact model pill, and the effort pill for a model that takes one. Nothing without models.
export function ModelChoicePickers({
  choice,
  hasHistory = false,
  disabled = false,
}: {
  choice: ModelChoice;
  hasHistory?: boolean;
  disabled?: boolean;
}) {
  if (!choice.options.length) return null;
  return (
    <>
      <ModelPicker
        compact
        options={choice.options}
        value={choice.model}
        onChange={choice.setModel}
        hasHistory={hasHistory}
        disabled={disabled}
      />
      {supportsEffort(choice.options, choice.model) && (
        <ReasoningEffortPicker
          value={choice.effort}
          onChange={choice.setEffort}
          disabled={disabled}
        />
      )}
    </>
  );
}
