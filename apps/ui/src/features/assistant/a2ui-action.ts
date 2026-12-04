import type { ActionPayload } from "@a2ui/web_core/v1_0";

// A click on a surface reaches the agent as the user's next message: the A2UI `action` envelope as one
// line of JSON. The chat shows it as its label, not as JSON.
export const formatA2uiAction = (action: ActionPayload): string =>
  JSON.stringify({ version: "1.0", action });

// The text to send for a click, or nothing while a run is going.
export const a2uiActionText = (
  action: ActionPayload,
  { running }: { running: boolean },
): string | undefined => (running ? undefined : formatA2uiAction(action));

// The label of a message that is exactly an A2UI action: its name, with the agent's `userMessage` beside
// it, so the agent's wording never stands in for what was pressed.
export const parseA2uiAction = (text: string): { label: string } | undefined => {
  if (!text.startsWith("{")) return undefined;
  try {
    const { version, action, ...rest } = JSON.parse(text) as Record<string, unknown>;
    if (version !== "1.0" || Object.keys(rest).length || typeof action !== "object" || !action)
      return undefined;
    const { name, userMessage } = action as { name?: unknown; userMessage?: unknown };
    if (typeof name !== "string" || !name) return undefined;
    return {
      label:
        typeof userMessage === "string" && userMessage.trim() ? `${name}: ${userMessage}` : name,
    };
  } catch {
    return undefined;
  }
};

export const userTurnText = (text: string): string => parseA2uiAction(text)?.label ?? text;
