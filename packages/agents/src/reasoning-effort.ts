// What OpenAI accepts as `reasoning_effort`; a model supports only some of them. Kept free of
// imports so the control service can share the list without loading the runtime.
export const reasoningEfforts = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;
export type ReasoningEffort = (typeof reasoningEfforts)[number];

export const isReasoningEffort = (value: unknown): value is ReasoningEffort =>
  reasoningEfforts.includes(value as ReasoningEffort);
