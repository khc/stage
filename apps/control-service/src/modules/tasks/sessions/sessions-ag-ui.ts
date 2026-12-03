import { EventType, type AGUIEvent } from "@ag-ui/core";
import type { Event } from "@google/adk";

export type AgUiMapper = {
  // The AG-UI events for one ADK event; nothing for an event that was already mapped.
  map: (event: Event) => AGUIEvent[];
};

const isUser = (event: Event) => event.author === "user" || event.content?.role === "user";

// Maps the whole ADK events of a session to AG-UI events. ADK delivers function results in
// user-role events, so a user event keeps its function responses and loses only its text.
export const createAgUiMapper = (): AgUiMapper => {
  const seen = new Set<string>();
  const pending: { name: string; id: string }[] = [];

  const map = (event: Event): AGUIEvent[] => {
    if (event.id) {
      if (seen.has(event.id)) return [];
      seen.add(event.id);
    }
    const out: AGUIEvent[] = [];
    let texts = 0;
    let tools = 0;
    let results = 0;
    for (const part of event.content?.parts ?? []) {
      if (part.text && !part.thought && !isUser(event)) {
        const messageId = `${event.id}-text-${texts++}`;
        out.push(
          { type: EventType.TEXT_MESSAGE_START, messageId, role: "assistant" },
          { type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta: part.text },
          { type: EventType.TEXT_MESSAGE_END, messageId },
        );
      }
      if (part.functionCall) {
        const { name = "Tool", args } = part.functionCall;
        const toolCallId = part.functionCall.id ?? `${event.id}-tool-${tools++}`;
        pending.push({ name, id: toolCallId });
        out.push(
          { type: EventType.TOOL_CALL_START, toolCallId, toolCallName: name },
          { type: EventType.TOOL_CALL_ARGS, toolCallId, delta: JSON.stringify(args ?? {}) },
          { type: EventType.TOOL_CALL_END, toolCallId },
        );
      }
      if (part.functionResponse) {
        const { name = "Tool", response } = part.functionResponse;
        const match = pending.findLastIndex((call) => call.name === name);
        const toolCallId =
          part.functionResponse.id ??
          (match >= 0 ? pending[match]!.id : `${event.id}-tool-${tools++}`);
        const byName = pending.findLastIndex((call) => call.id === toolCallId);
        if (byName >= 0) pending.splice(byName, 1);
        out.push({
          type: EventType.TOOL_CALL_RESULT,
          messageId: `${event.id}-result-${results++}`,
          toolCallId,
          content: JSON.stringify(response),
        });
      }
    }
    return out;
  };

  return { map };
};
