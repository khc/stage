import type { ModelRef } from "@/lib/api";

export type Effort = NonNullable<ModelRef["reasoningEffort"]>;

// Every value the service accepts, in the order the pickers list them. `satisfies` makes `tsc` fail
// when the service gains or loses a value, so this list cannot drift from it.
const EFFORT_LABELS = {
  none: "None",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
} satisfies Record<Effort, string>;

export const effortLabel = (effort: Effort): string => EFFORT_LABELS[effort];

export const EFFORT_CHOICES = (Object.entries(EFFORT_LABELS) as [Effort, string][]).map(
  ([value, label]) => ({ value, label }),
);
