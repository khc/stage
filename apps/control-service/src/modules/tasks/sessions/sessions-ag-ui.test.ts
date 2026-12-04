import { describe, expect, test } from "bun:test";

import { EventType } from "@ag-ui/core";
import type { Event } from "@google/adk";

import fixture from "./fixtures/ag-ui-session.json";
import { createAgUiMapper } from "./sessions-ag-ui";

type Part = Record<string, unknown>;
const event = (id: string | undefined, author: string, parts: Part[], role = "model", rest = {}) =>
  ({ id, author, content: { role, parts }, ...rest }) as unknown as Event;
const meta = (eventId: string, author: string, extra = {}) => ({
  metadata: { eventId, author, ...extra },
});

describe("AG-UI mapper", () => {
  test("model text becomes one text message, named after its author", () => {
    const { map } = createAgUiMapper();
    const m = meta("e1", "agent");
    expect(map(event("e1", "agent", [{ text: "hello" }], "model", { timestamp: 7 }))).toEqual([
      {
        type: EventType.TEXT_MESSAGE_START,
        messageId: "e1-text-0",
        role: "assistant",
        name: "agent",
        timestamp: 7,
        ...m,
      },
      {
        type: EventType.TEXT_MESSAGE_CONTENT,
        messageId: "e1-text-0",
        delta: "hello",
        timestamp: 7,
        ...m,
      },
      { type: EventType.TEXT_MESSAGE_END, messageId: "e1-text-0", timestamp: 7, ...m },
    ]);
  });

  test("an event with two text parts gets two distinct message ids", () => {
    const { map } = createAgUiMapper();
    const ids = map(event("e1", "agent", [{ text: "a" }, { text: "b" }]))
      .filter((e) => e.type === EventType.TEXT_MESSAGE_START)
      .map((e) => (e as { messageId: string }).messageId);
    expect(ids).toEqual(["e1-text-0", "e1-text-1"]);
  });

  test("empty and whitespace-only text are skipped", () => {
    const { map } = createAgUiMapper();
    expect(map(event("e1", "agent", [{ text: "" }, { text: "  \n" }]))).toEqual([]);
  });

  test("the text of a user event is a user message", () => {
    const { map } = createAgUiMapper();
    const out = map(event("e1", "user", [{ text: " hi " }, { text: "there" }], "user"));
    expect(out.map((e) => e.type)).toEqual([
      EventType.TEXT_MESSAGE_START,
      EventType.TEXT_MESSAGE_CONTENT,
      EventType.TEXT_MESSAGE_END,
    ]);
    expect(out[0]).toMatchObject({ messageId: "e1-text-0", role: "user", name: "user" });
    expect(out[1]).toMatchObject({ delta: "hi \nthere" });
  });

  test("a user event with no text emits no message", () => {
    const { map } = createAgUiMapper();
    expect(map(event("e1", "user", [{ text: "  " }], "user"))).toEqual([]);
  });

  test("a thought becomes the reasoning sequence, and an empty one is skipped", () => {
    const { map } = createAgUiMapper();
    const out = map(
      event("e1", "agent", [
        { text: " hmm ", thought: true },
        { text: "", thought: true },
      ]),
    );
    expect(out.map((e) => e.type)).toEqual([
      EventType.REASONING_START,
      EventType.REASONING_MESSAGE_START,
      EventType.REASONING_MESSAGE_CONTENT,
      EventType.REASONING_MESSAGE_END,
      EventType.REASONING_END,
    ]);
    expect(out[1]).toMatchObject({ messageId: "e1-thought-0", role: "reasoning" });
    expect(out[2]).toMatchObject({ messageId: "e1-thought-0", delta: "hmm" });
  });

  test("an error message is a custom event, even on an event with no parts", () => {
    const { map } = createAgUiMapper();
    expect(map(event("e1", "agent", [], "model", { errorMessage: "quota" }))).toEqual([
      { type: EventType.CUSTOM, name: "error_message", value: "quota", ...meta("e1", "agent") },
    ]);
  });

  test("a function call is started, given its args and ended, with its own id", () => {
    const { map } = createAgUiMapper();
    const m = meta("e1", "agent");
    expect(
      map(event("e1", "agent", [{ functionCall: { id: "c1", name: "search", args: { q: "x" } } }])),
    ).toEqual([
      { type: EventType.TOOL_CALL_START, toolCallId: "c1", toolCallName: "search", ...m },
      { type: EventType.TOOL_CALL_ARGS, toolCallId: "c1", delta: '{"q":"x"}', ...m },
      { type: EventType.TOOL_CALL_END, toolCallId: "c1", ...m },
    ]);
  });

  test("a function call without an id gets a synthetic one and empty args", () => {
    const { map } = createAgUiMapper();
    const [start, args] = map(event("e1", "agent", [{ functionCall: { name: "search" } }]));
    expect(start).toMatchObject({ toolCallId: "e1-tool-0", toolCallName: "search" });
    expect(args).toMatchObject({ delta: "{}" });
  });

  test("a response is linked to its call by id, or else by name, and carries the tool name", () => {
    const { map } = createAgUiMapper();
    map(event("e1", "agent", [{ functionCall: { id: "c1", name: "search" } }]));
    expect(
      map(
        event("e2", "agent", [
          { functionResponse: { id: "c1", name: "search", response: { n: 1 } } },
        ]),
      ),
    ).toEqual([
      {
        type: EventType.TOOL_CALL_RESULT,
        messageId: "e2-result-0",
        toolCallId: "c1",
        content: '{"n":1}',
        ...meta("e2", "agent", { toolName: "search" }),
      },
    ]);
    map(event("e3", "agent", [{ functionCall: { name: "lookup" } }]));
    expect(
      map(event("e4", "agent", [{ functionResponse: { name: "lookup", response: "ok" } }])),
    ).toMatchObject([
      { type: EventType.TOOL_CALL_RESULT, toolCallId: "e3-tool-0", content: '"ok"' },
    ]);
  });

  test("a response without a body is an empty object", () => {
    const { map } = createAgUiMapper();
    expect(map(event("e1", "agent", [{ functionResponse: { name: "orphan" } }]))).toMatchObject([
      { type: EventType.TOOL_CALL_RESULT, content: "{}" },
    ]);
  });

  test("a user-role event carrying only a function response still emits the result, and no text", () => {
    const { map } = createAgUiMapper();
    map(event("e1", "agent", [{ functionCall: { name: "search" } }]));
    expect(
      map(
        event(
          "e2",
          "user",
          [{ functionResponse: { name: "search", response: { hits: 2 } } }],
          "user",
        ),
      ),
    ).toMatchObject([{ type: EventType.TOOL_CALL_RESULT, toolCallId: "e1-tool-0" }]);
  });

  test("a response with no call still emits, with a synthetic call id", () => {
    const { map } = createAgUiMapper();
    expect(
      map(event("e1", "agent", [{ functionResponse: { name: "orphan", response: 1 } }])),
    ).toMatchObject([{ type: EventType.TOOL_CALL_RESULT, toolCallId: "e1-tool-0", content: "1" }]);
  });

  describe("render_ui", () => {
    const messages = [
      { version: "1.0", createSurface: { surfaceId: "s1" } },
      { version: "1.0", updateComponents: { surfaceId: "s1", components: [] } },
    ];
    const render = (id: string, response: unknown, callId = "c1") =>
      event(
        id,
        "user",
        [{ functionResponse: { id: callId, name: "render_ui", response } }],
        "user",
      );

    test("a result with messages is followed by one a2ui event carrying its call id", () => {
      const { map } = createAgUiMapper();
      map(event("e1", "agent", [{ functionCall: { id: "c1", name: "render_ui" } }]));
      const out = map(render("e2", { messages }));
      expect(out.map((e) => e.type)).toEqual([EventType.TOOL_CALL_RESULT, EventType.CUSTOM]);
      expect(out[1]).toEqual({
        type: EventType.CUSTOM,
        name: "a2ui",
        value: { toolCallId: "c1", messages },
        ...meta("e2", "user"),
      });
    });

    test("an error result and a result with no messages emit no a2ui event", () => {
      const { map } = createAgUiMapper();
      expect(map(render("e1", { error: "invalid_a2ui", detail: "x" })).map((e) => e.type)).toEqual([
        EventType.TOOL_CALL_RESULT,
      ]);
      expect(map(render("e2", { messages: [] })).map((e) => e.type)).toEqual([
        EventType.TOOL_CALL_RESULT,
      ]);
      expect(map(render("e3", "ok")).map((e) => e.type)).toEqual([EventType.TOOL_CALL_RESULT]);
    });

    test("another tool that returns messages is not an a2ui surface", () => {
      const { map } = createAgUiMapper();
      const other = event(
        "e1",
        "user",
        [{ functionResponse: { id: "c1", name: "search", response: { messages } } }],
        "user",
      );
      expect(map(other).map((e) => e.type)).toEqual([EventType.TOOL_CALL_RESULT]);
    });

    test("two render_ui results in one event give two a2ui events with their own call ids", () => {
      const { map } = createAgUiMapper();
      const both = event(
        "e1",
        "user",
        [
          { functionResponse: { id: "c1", name: "render_ui", response: { messages } } },
          { functionResponse: { id: "c2", name: "render_ui", response: { messages } } },
        ],
        "user",
      );
      const ids = map(both)
        .filter((e) => e.type === EventType.CUSTOM)
        .map((e) => (e as unknown as { value: { toolCallId: string } }).value.toolCallId);
      expect(ids).toEqual(["c1", "c2"]);
    });

    test("an event that was already mapped emits no second a2ui event", () => {
      const { map } = createAgUiMapper();
      const e = render("e1", { messages });
      expect(map(e)).toHaveLength(2);
      expect(map(e)).toEqual([]);
    });
  });

  test("an event that was already mapped emits nothing", () => {
    const { map } = createAgUiMapper();
    const e = event("e1", "agent", [{ text: "hello" }]);
    expect(map(e)).toHaveLength(3);
    expect(map(e)).toEqual([]);
  });

  test("an event without an id gets a unique id, and the same one mapped twice emits once", () => {
    const { map } = createAgUiMapper();
    const ids = (events: ReturnType<typeof map>) =>
      events
        .filter((e) => e.type === EventType.TEXT_MESSAGE_START)
        .map((e) => (e as { messageId: string }).messageId);
    expect(ids(map(event(undefined, "agent", [{ text: "a" }])))).toEqual(["evt-0-text-0"]);
    expect(ids(map(event(undefined, "agent", [{ text: "b" }])))).toEqual(["evt-1-text-0"]);
    expect(map(event(undefined, "agent", [{ text: "a" }]))).toEqual([]);
  });

  test("a whole session maps to the golden fixture the UI reducer is tested against", () => {
    const { map } = createAgUiMapper();
    const out = (fixture.adkEvents as unknown as Event[]).flatMap((e) => map(e));
    expect(JSON.parse(JSON.stringify(out))).toEqual(fixture.agUiEvents);
  });
});
