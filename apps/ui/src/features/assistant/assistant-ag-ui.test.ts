import { expect, test } from "bun:test";

import { EventType, type AGUIEvent } from "@ag-ui/core";

import type { SessionEvent } from "@/lib/api";

import fixture from "../../../../control-service/src/modules/tasks/sessions/fixtures/ag-ui-session.json";
import { agUiToTurns, initialAgUiState, reduceAgUi, type AgUiState } from "./assistant-ag-ui";
import { groupChatTurns, threadA2ui } from "./assistant-model";

const ev = (event: Record<string, unknown>) => event as unknown as AGUIEvent;
const stamp = (eventId: string, author = "agent", extra = {}) => ({
  timestamp: 10,
  metadata: { eventId, author, ...extra },
});
const message = (id: string, role: "assistant" | "user", text: string, eventId = "e1") => [
  ev({ type: EventType.TEXT_MESSAGE_START, messageId: id, role, ...stamp(eventId) }),
  ev({ type: EventType.TEXT_MESSAGE_CONTENT, messageId: id, delta: text, ...stamp(eventId) }),
  ev({ type: EventType.TEXT_MESSAGE_END, messageId: id, ...stamp(eventId) }),
];
const call = (id: string, name: string, args: string, eventId = "e1") => [
  ev({ type: EventType.TOOL_CALL_START, toolCallId: id, toolCallName: name, ...stamp(eventId) }),
  ev({ type: EventType.TOOL_CALL_ARGS, toolCallId: id, delta: args, ...stamp(eventId) }),
  ev({ type: EventType.TOOL_CALL_END, toolCallId: id, ...stamp(eventId) }),
];
const result = (id: string, content: string, eventId = "e2", extra = {}) =>
  ev({
    type: EventType.TOOL_CALL_RESULT,
    messageId: `${eventId}-result-0`,
    toolCallId: id,
    content,
    ...stamp(eventId, "user", extra),
  });
const fold = (events: AGUIEvent[], from: AgUiState = initialAgUiState) =>
  events.reduce(reduceAgUi, from);

test("model text becomes an assistant turn", () => {
  const turns = agUiToTurns(fold(message("m1", "assistant", "hello")));
  expect(turns).toEqual([
    {
      id: "e1",
      kind: "assistant",
      author: "agent",
      textSegments: ["hello"],
      tools: [],
      thoughts: [],
      a2ui: [],
      timestamp: 10,
    },
  ]);
});

test("a user message starts a turn of its own", () => {
  const events = [
    ...message("u1", "user", "hi", "e1"),
    ...message("m1", "assistant", "hello", "e2"),
    ...message("u2", "user", "more", "e3"),
  ];
  expect(agUiToTurns(fold(events)).map((t) => [t.kind, t.id])).toEqual([
    ["user", "e1"],
    ["assistant", "e2"],
    ["user", "e3"],
  ]);
});

test("a tool call is pending until its result arrives, and the result fills it in", () => {
  const called = fold(call("c1", "search", '{"q":"x"}'));
  expect((agUiToTurns(called)[0] as { tools: unknown[] }).tools).toEqual([
    { id: "c1", name: "search", args: { q: "x" }, pending: true },
  ]);
  const done = fold([result("c1", '{"n":1}')], called);
  expect((agUiToTurns(done)[0] as { tools: unknown[] }).tools).toEqual([
    { id: "c1", name: "search", args: { q: "x" }, response: { n: 1 }, pending: false },
  ]);
});

test("a result with no call is named after its tool", () => {
  const state = fold([result("c9", '"ok"', "e2", { toolName: "lookup" })]);
  expect((agUiToTurns(state)[0] as { tools: unknown[] }).tools).toEqual([
    { id: "c9", name: "lookup", response: "ok", pending: false },
  ]);
});

test("thoughts and errors join the assistant turn", () => {
  const state = fold([
    ev({ type: EventType.REASONING_START, messageId: "t1", ...stamp("e1") }),
    ev({
      type: EventType.REASONING_MESSAGE_START,
      messageId: "t1",
      role: "reasoning",
      ...stamp("e1"),
    }),
    ev({
      type: EventType.REASONING_MESSAGE_CONTENT,
      messageId: "t1",
      delta: "hmm",
      ...stamp("e1"),
    }),
    ev({ type: EventType.REASONING_MESSAGE_END, messageId: "t1", ...stamp("e1") }),
    ev({ type: EventType.REASONING_END, messageId: "t1", ...stamp("e1") }),
    ev({ type: EventType.CUSTOM, name: "error_message", value: "boom", ...stamp("e2") }),
    ev({ type: EventType.CUSTOM, name: "error_message", value: "again", ...stamp("e3") }),
  ]);
  expect(agUiToTurns(state)[0]).toMatchObject({ thoughts: ["hmm"], errorMessage: "boom\nagain" });
});

test("replaying the stream gives the same state, and keeps a result already received", () => {
  const events = [
    ...message("u1", "user", "hi", "e0"),
    ...call("c1", "search", "{}"),
    result("c1", '{"n":1}'),
    ...message("m1", "assistant", "done", "e3"),
  ];
  const once = fold(events);
  const twice = fold(events, once);
  expect(twice).toEqual(once);
  expect(agUiToTurns(twice)).toEqual(agUiToTurns(once));
  // Half way through a replay the result is still there.
  const midway = fold(call("c1", "search", "{}"), once);
  expect((agUiToTurns(midway)[1] as { tools: { pending: boolean }[] }).tools[0]!.pending).toBe(
    false,
  );
});

test("a message that starts again replaces its buffer", () => {
  const [start, , end] = message("m1", "assistant", "", "e1");
  const content = (delta: string) =>
    ev({ type: EventType.TEXT_MESSAGE_CONTENT, messageId: "m1", delta, ...stamp("e1") });
  const state = fold([start!, content("half"), start!, content("whole"), end!]);
  expect((agUiToTurns(state)[0] as { textSegments: string[] }).textSegments).toEqual(["whole"]);
});

test("the run goes from pending to running on content, then ends", () => {
  const started = (status: string, startedAt?: number) =>
    ev({ type: EventType.RUN_STARTED, threadId: "s", runId: "r", metadata: { status, startedAt } });
  let state = fold([started("pending")]);
  expect(state.run).toEqual({ status: "pending", startedAt: undefined });
  state = fold(message("m1", "assistant", "x"), state);
  expect(state.run?.status).toBe("running");
  state = fold(
    [ev({ type: EventType.RUN_FINISHED, threadId: "s", runId: "r", metadata: { startedAt: 7 } })],
    state,
  );
  expect(state.run).toEqual({ status: "succeeded", startedAt: 7 });
  state = fold(
    [ev({ type: EventType.RUN_ERROR, message: "boom", metadata: { startedAt: 7 } })],
    state,
  );
  expect(state.run).toEqual({ status: "failed", startedAt: 7, error: "boom" });
  // Entries are never cleared by a run event.
  expect(state.entries).toHaveLength(1);
  // A run start does not clear entries either.
  expect(fold([started("running", 8)], state).entries).toHaveLength(1);
});

test("replayed history does not make an idle session run", () => {
  const idle = ev({
    type: EventType.RUN_STARTED,
    threadId: "s",
    runId: "s",
    metadata: { status: "idle" },
  });
  const state = fold([idle, ...message("m1", "assistant", "old answer")]);
  expect(state.run?.status).toBe("idle");
  expect(agUiToTurns(state)).toHaveLength(1);
});

test("an event that changes nothing returns the same state", () => {
  const state = fold([
    ev({
      type: EventType.RUN_STARTED,
      threadId: "s",
      runId: "r",
      metadata: { status: "running", startedAt: 1 },
    }),
  ]);
  expect(reduceAgUi(state, ev({ type: EventType.STATE_SNAPSHOT, snapshot: {} }))).toBe(state);
  expect(
    reduceAgUi(
      state,
      ev({
        type: EventType.RUN_STARTED,
        threadId: "s",
        runId: "r",
        metadata: { status: "running", startedAt: 1 },
      }),
    ),
  ).toBe(state);
  expect(
    reduceAgUi(state, ev({ type: EventType.CUSTOM, name: "other", value: 1, ...stamp("e1") })),
  ).toBe(state);
});

test("a result with no body is an empty object", () => {
  const state = fold([result("c1", "{}", "e2", { toolName: "x" })]);
  expect((agUiToTurns(state)[0] as { tools: { response: unknown }[] }).tools[0]!.response).toEqual(
    {},
  );
});

test("the golden session folds to the turns groupChatTurns builds from its ADK events", () => {
  const strip = (turns: ReturnType<typeof agUiToTurns>) =>
    turns.map((turn) =>
      turn.kind === "assistant"
        ? { ...turn, tools: turn.tools.map(({ id: _id, ...tool }) => tool) }
        : turn,
    );
  const fromStream = agUiToTurns(fold(fixture.agUiEvents as unknown as AGUIEvent[]));
  const fromEvents = groupChatTurns(fixture.adkEvents as unknown as SessionEvent[]);
  expect(fromStream.length).toBeGreaterThan(2);
  expect(strip(fromStream)).toEqual(strip(fromEvents));
});

const surface = (id: string) => [
  { version: "1.0", createSurface: { surfaceId: id } },
  { version: "1.0", updateComponents: { surfaceId: id, components: [] } },
];
const a2ui = (toolCallId: string, messages: unknown[], eventId = "e2") =>
  ev({
    type: EventType.CUSTOM,
    name: "a2ui",
    value: { toolCallId, messages },
    ...stamp(eventId, "user"),
  });
const rendered = (toolCallId: string, messages: unknown[], eventId = "e2") => [
  ...call(toolCallId, "render_ui", "{}", "e1"),
  result(toolCallId, JSON.stringify({ messages }), eventId, { toolName: "render_ui" }),
  a2ui(toolCallId, messages, eventId),
];

test("an a2ui event puts the surface messages on the turn and keeps render_ui out of the tools", () => {
  const turns = agUiToTurns(
    fold([...rendered("c1", surface("s1")), ...message("m1", "assistant", "Here", "e3")]),
  );
  expect(turns).toHaveLength(1);
  expect(turns[0]).toMatchObject({
    kind: "assistant",
    a2ui: surface("s1"),
    textSegments: ["Here"],
    tools: [],
  });
});

test("two a2ui events of one ADK event are kept apart, and a replay changes nothing", () => {
  const events = [a2ui("c1", surface("s1")), a2ui("c2", surface("s2"))];
  const once = fold(events);
  expect(agUiToTurns(once)[0]).toMatchObject({ a2ui: [...surface("s1"), ...surface("s2")] });
  expect(fold(events, once)).toEqual(once);
});

test("an a2ui event without a call id or messages is ignored", () => {
  const state = fold([
    ev({
      type: EventType.CUSTOM,
      name: "a2ui",
      value: { messages: surface("s1") },
      ...stamp("e1"),
    }),
    ev({
      type: EventType.CUSTOM,
      name: "a2ui",
      value: { toolCallId: "c1", messages: "x" },
      ...stamp("e1"),
    }),
    ev({ type: EventType.CUSTOM, name: "a2ui", value: null, ...stamp("e1") }),
  ]);
  expect(state.entries).toEqual([]);
});

test("a later turn can update a surface of an earlier one: the thread list holds both", () => {
  const update = [{ version: "1.0", updateDataModel: { surfaceId: "s1", path: "/a", value: 1 } }];
  const turns = agUiToTurns(
    fold([
      ...rendered("c1", surface("s1")),
      ...message("u1", "user", "go", "e5"),
      a2ui("c2", update, "e6"),
    ]),
  );
  expect(turns.map((t) => t.kind)).toEqual(["assistant", "user", "assistant"]);
  expect(turns[0]).toMatchObject({ a2ui: surface("s1") });
  expect(turns[2]).toMatchObject({ a2ui: update });
  expect(threadA2ui(turns)).toEqual([...surface("s1"), ...update]);
});

test("a user message that is an a2ui action shows its name and message, as groupChatTurns does", () => {
  const text = JSON.stringify({
    version: "1.0",
    action: { name: "go", userMessage: "Go ahead", surfaceId: "s1" },
  });
  expect(agUiToTurns(fold(message("u1", "user", text)))[0]).toMatchObject({
    kind: "user",
    text: "go: Go ahead",
  });
  const events = [
    { id: "u1", author: "user", content: { role: "user", parts: [{ text }] } },
  ] as unknown as SessionEvent[];
  expect(groupChatTurns(events)[0]).toMatchObject({ kind: "user", text: "go: Go ahead" });
});
