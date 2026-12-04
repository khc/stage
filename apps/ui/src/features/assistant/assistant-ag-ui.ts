import { EventType, type AGUIEvent } from "@ag-ui/core";

import { userTurnText } from "./a2ui-action";
import { RENDER_UI_TOOL, type ChatTurn, type ToolActivity } from "./assistant-model";

// The run the stream describes. `pending` is a session whose run is not recorded yet, `idle` one
// with history and no recorded run.
export type AgUiRun = {
  status: "pending" | "idle" | "running" | "succeeded" | "failed";
  startedAt?: number;
  error?: string;
};

type Stamp = { eventId: string; author?: string; timestamp?: number };
type Entry =
  | (Stamp & { key: string; kind: "user" | "text" | "thought" | "error"; text: string })
  | (Stamp & { key: string; kind: "tool"; tool: ToolActivity })
  | (Stamp & { key: string; kind: "a2ui"; messages: unknown[] });
type Open =
  | (Stamp & { kind: "user" | "text" | "thought"; text: string })
  | (Stamp & { kind: "tool"; name: string; args: string });

// Entries are upserted by key, so replaying the stream (a reconnect replays the whole session)
// never duplicates one. Open buffers hold the messages and tool calls still being streamed.
export type AgUiState = { entries: Entry[]; open: Record<string, Open>; run?: AgUiRun };

export const initialAgUiState: AgUiState = { entries: [], open: {} };

const stampOf = (event: AGUIEvent, fallbackId: string): Stamp => {
  const metadata = (event.metadata ?? {}) as { eventId?: string; author?: string };
  return {
    eventId: metadata.eventId ?? fallbackId,
    author: metadata.author,
    timestamp: event.timestamp,
  };
};

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const upsert = (state: AgUiState, entry: Entry): Entry[] => {
  const at = state.entries.findIndex((e) => e.key === entry.key);
  if (at < 0) return [...state.entries, entry];
  return JSON.stringify(state.entries[at]) === JSON.stringify(entry)
    ? state.entries
    : state.entries.with(at, entry);
};

const open = (state: AgUiState, key: string, buffer: Open): AgUiState => ({
  ...state,
  open: { ...state.open, [key]: buffer },
});

const append = (state: AgUiState, key: string, delta: string): AgUiState => {
  const buffer = state.open[key];
  if (!buffer) return state;
  const next =
    buffer.kind === "tool"
      ? { ...buffer, args: buffer.args + delta }
      : { ...buffer, text: buffer.text + delta };
  return open(state, key, next);
};

const withoutOpen = (state: AgUiState, key: string): Record<string, Open> => {
  const { [key]: _closed, ...rest } = state.open;
  return rest;
};

const commitMessage = (state: AgUiState, messageId: string): AgUiState => {
  const buffer = state.open[messageId];
  if (!buffer || buffer.kind === "tool") return state;
  const { kind, text, ...stamp } = buffer;
  return {
    ...state,
    entries: upsert(state, { ...stamp, key: messageId, kind, text }),
    open: withoutOpen(state, messageId),
  };
};

const commitTool = (state: AgUiState, toolCallId: string): AgUiState => {
  const buffer = state.open[toolCallId];
  if (!buffer || buffer.kind !== "tool") return state;
  const { name, args, kind: _kind, ...stamp } = buffer;
  const previous = state.entries.find((e) => e.key === toolCallId);
  // A replay must not drop a result that already arrived.
  const kept = previous?.kind === "tool" ? previous.tool : undefined;
  const tool: ToolActivity = {
    ...kept,
    id: toolCallId,
    name,
    args: parse(args),
    pending: kept?.pending ?? true,
  };
  return {
    ...state,
    entries: upsert(state, { ...stamp, key: toolCallId, kind: "tool", tool }),
    open: withoutOpen(state, toolCallId),
  };
};

const finishRun = (state: AgUiState, event: AGUIEvent, run: AgUiRun): AgUiState => {
  const metadata = (event.metadata ?? {}) as { startedAt?: number };
  const next = { ...run, startedAt: metadata.startedAt ?? state.run?.startedAt };
  return JSON.stringify(state.run) === JSON.stringify(next) ? state : { ...state, run: next };
};

const isContent = (type: EventType) =>
  type === EventType.TEXT_MESSAGE_START ||
  type === EventType.REASONING_MESSAGE_START ||
  type === EventType.TOOL_CALL_START ||
  type === EventType.TOOL_CALL_RESULT ||
  type === EventType.CUSTOM;

const reduce = (state: AgUiState, event: AGUIEvent): AgUiState => {
  switch (event.type) {
    case EventType.RUN_STARTED: {
      const metadata = (event.metadata ?? {}) as Partial<AgUiRun>;
      const run: AgUiRun = { status: metadata.status ?? "running", startedAt: metadata.startedAt };
      return JSON.stringify(state.run) === JSON.stringify(run) ? state : { ...state, run };
    }
    case EventType.RUN_FINISHED:
      return finishRun(state, event, { status: "succeeded" });
    case EventType.RUN_ERROR:
      return finishRun(state, event, { status: "failed", error: event.message });
    case EventType.TEXT_MESSAGE_START:
      return open(state, event.messageId, {
        ...stampOf(event, event.messageId),
        kind: event.role === "user" ? "user" : "text",
        text: "",
      });
    case EventType.TEXT_MESSAGE_CONTENT:
    case EventType.REASONING_MESSAGE_CONTENT:
      return append(state, event.messageId, event.delta);
    case EventType.TEXT_MESSAGE_END:
    case EventType.REASONING_MESSAGE_END:
      return commitMessage(state, event.messageId);
    case EventType.REASONING_MESSAGE_START:
      return open(state, event.messageId, {
        ...stampOf(event, event.messageId),
        kind: "thought",
        text: "",
      });
    case EventType.TOOL_CALL_START:
      return open(state, event.toolCallId, {
        ...stampOf(event, event.toolCallId),
        kind: "tool",
        name: event.toolCallName,
        args: "",
      });
    case EventType.TOOL_CALL_ARGS:
      return append(state, event.toolCallId, event.delta);
    case EventType.TOOL_CALL_END:
      return commitTool(state, event.toolCallId);
    case EventType.TOOL_CALL_RESULT: {
      const stamp = stampOf(event, event.messageId);
      const at = state.entries.findIndex((e) => e.key === event.toolCallId);
      const previous = state.entries[at];
      const metadata = (event.metadata ?? {}) as { toolName?: string };
      const response = typeof event.content === "string" ? parse(event.content) : event.content;
      const tool: ToolActivity =
        previous?.kind === "tool"
          ? { ...previous.tool, response, pending: false }
          : {
              id: event.toolCallId,
              name: metadata.toolName ?? "Tool",
              response,
              pending: false,
            };
      const base =
        previous?.kind === "tool"
          ? { ...previous, timestamp: stamp.timestamp ?? previous.timestamp }
          : stamp;
      return {
        ...state,
        entries: upsert(state, { ...base, key: event.toolCallId, kind: "tool", tool }),
      };
    }
    case EventType.CUSTOM: {
      if (event.name === "a2ui") {
        const { toolCallId, messages } = (event.value ?? {}) as {
          toolCallId?: unknown;
          messages?: unknown;
        };
        if (typeof toolCallId !== "string" || !Array.isArray(messages)) return state;
        const stamp = stampOf(event, event.name);
        return {
          ...state,
          entries: upsert(state, { ...stamp, key: `${toolCallId}-a2ui`, kind: "a2ui", messages }),
        };
      }
      if (event.name !== "error_message") return state;
      const stamp = stampOf(event, event.name);
      return {
        ...state,
        entries: upsert(state, {
          ...stamp,
          key: `${stamp.eventId}-error`,
          kind: "error",
          text: String(event.value),
        }),
      };
    }
    default:
      return state;
  }
};

// Folds one AG-UI event into the state; an event that changes nothing returns the same state.
export const reduceAgUi = (state: AgUiState, event: AGUIEvent): AgUiState => {
  const next =
    state.run?.status === "pending" && isContent(event.type)
      ? { ...state, run: { ...state.run, status: "running" as const } }
      : state;
  return reduce(next, event);
};

type AssistantTurn = Extract<ChatTurn, { kind: "assistant" }>;

// The same turns as `groupChatTurns` gives for the session's events: a user entry starts a turn and
// everything else joins the current assistant turn.
export const agUiToTurns = ({ entries }: AgUiState): ChatTurn[] => {
  const turns: ChatTurn[] = [];
  let current: AssistantTurn | null = null;
  for (const entry of entries) {
    if (entry.kind === "user") {
      current = null;
      turns.push({
        id: entry.eventId,
        kind: "user",
        text: userTurnText(entry.text),
        timestamp: entry.timestamp,
      });
      continue;
    }
    if (!current) {
      current = {
        id: entry.eventId,
        kind: "assistant",
        author: entry.author,
        textSegments: [],
        tools: [],
        thoughts: [],
        a2ui: [],
        timestamp: entry.timestamp,
      };
      turns.push(current);
    }
    if (entry.author && entry.author !== "user") current.author = entry.author;
    if (entry.timestamp != null) current.timestamp = entry.timestamp;
    if (entry.kind === "text") current.textSegments.push(entry.text);
    else if (entry.kind === "thought") current.thoughts.push(entry.text);
    else if (entry.kind === "a2ui") current.a2ui.push(...entry.messages);
    else if (entry.kind === "tool") {
      if (entry.tool.name !== RENDER_UI_TOOL) current.tools.push(entry.tool);
    } else
      current.errorMessage = current.errorMessage
        ? `${current.errorMessage}\n${entry.text}`
        : entry.text;
  }
  return turns;
};
