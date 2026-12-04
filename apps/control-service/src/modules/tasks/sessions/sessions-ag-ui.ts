import { EventType, type AGUIEvent } from "@ag-ui/core";
import type { Event } from "@google/adk";

export type AgUiMapper = {
  // The AG-UI events for one ADK event; nothing for an event that was already mapped.
  map: (event: Event) => AGUIEvent[];
};

const isUser = (event: Event) => event.author === "user" || event.content?.role === "user";

// RENDER_UI_TOOL of @stage/tools/render-ui; this service does not depend on that package. The tool
// validates its messages, so only the result of a successful call is passed on to the chat.
const RENDER_UI_TOOL = "render_ui";

const a2uiMessages = (toolName: string, response: unknown): unknown[] | undefined => {
  if (toolName !== RENDER_UI_TOOL || typeof response !== "object" || response === null)
    return undefined;
  const { messages } = response as { messages?: unknown };
  return Array.isArray(messages) && messages.length ? messages : undefined;
};

// Maps the whole ADK events of a session to AG-UI events. Every emitted event carries the ADK
// timestamp and `metadata.eventId` / `metadata.author`, so a client can rebuild a chat turn from them.
// ADK delivers function results in user-role events, so a user event keeps its function responses.
export const createAgUiMapper = (): AgUiMapper => {
  // An event without an id is told apart by its time and content.
  const seen = new Set<string>();
  const pending: { name: string; id: string }[] = [];
  let anonymous = 0;

  const map = (event: Event): AGUIEvent[] => {
    const key = event.id ?? `${event.timestamp}:${JSON.stringify(event.content)}`;
    if (seen.has(key)) return [];
    seen.add(key);

    const eventId = event.id ?? `evt-${anonymous++}`;
    const base = (extra: Record<string, unknown> = {}) => ({
      timestamp: event.timestamp,
      metadata: { eventId, author: event.author, ...extra },
    });
    const parts = event.content?.parts ?? [];
    const out: AGUIEvent[] = [];
    const message = (messageId: string, role: "assistant" | "user", delta: string) =>
      out.push(
        { type: EventType.TEXT_MESSAGE_START, messageId, role, name: event.author, ...base() },
        { type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta, ...base() },
        { type: EventType.TEXT_MESSAGE_END, messageId, ...base() },
      );

    if (isUser(event)) {
      const text = parts
        .filter((part) => !part.functionResponse && part.text != null)
        .map((part) => part.text!)
        .join("\n")
        .trim();
      if (text) message(`${eventId}-text-0`, "user", text);
    }

    let texts = 0;
    let thoughts = 0;
    let tools = 0;
    let results = 0;
    for (const part of parts) {
      if (part.text?.trim() && !isUser(event)) {
        if (part.thought) {
          const messageId = `${eventId}-thought-${thoughts++}`;
          out.push(
            { type: EventType.REASONING_START, messageId, ...base() },
            { type: EventType.REASONING_MESSAGE_START, messageId, role: "reasoning", ...base() },
            {
              type: EventType.REASONING_MESSAGE_CONTENT,
              messageId,
              delta: part.text.trim(),
              ...base(),
            },
            { type: EventType.REASONING_MESSAGE_END, messageId, ...base() },
            { type: EventType.REASONING_END, messageId, ...base() },
          );
        } else {
          message(`${eventId}-text-${texts++}`, "assistant", part.text);
        }
      }
      if (part.functionCall) {
        const { name = "Tool", args } = part.functionCall;
        const toolCallId = part.functionCall.id ?? `${eventId}-tool-${tools++}`;
        pending.push({ name, id: toolCallId });
        out.push(
          { type: EventType.TOOL_CALL_START, toolCallId, toolCallName: name, ...base() },
          {
            type: EventType.TOOL_CALL_ARGS,
            toolCallId,
            delta: JSON.stringify(args ?? {}),
            ...base(),
          },
          { type: EventType.TOOL_CALL_END, toolCallId, ...base() },
        );
      }
      if (part.functionResponse) {
        const { name = "Tool", response } = part.functionResponse;
        const match = pending.findLastIndex((call) => call.name === name);
        const toolCallId =
          part.functionResponse.id ??
          (match >= 0 ? pending[match]!.id : `${eventId}-tool-${tools++}`);
        const byId = pending.findLastIndex((call) => call.id === toolCallId);
        if (byId >= 0) pending.splice(byId, 1);
        out.push({
          type: EventType.TOOL_CALL_RESULT,
          messageId: `${eventId}-result-${results++}`,
          toolCallId,
          content: JSON.stringify(response ?? {}),
          ...base({ toolName: name }),
        });
        const surface = a2uiMessages(name, response);
        if (surface) {
          out.push({
            type: EventType.CUSTOM,
            name: "a2ui",
            value: { toolCallId, messages: surface },
            ...base(),
          });
        }
      }
    }
    if (event.errorMessage) {
      out.push({
        type: EventType.CUSTOM,
        name: "error_message",
        value: event.errorMessage,
        ...base(),
      });
    }
    return out;
  };

  return { map };
};
