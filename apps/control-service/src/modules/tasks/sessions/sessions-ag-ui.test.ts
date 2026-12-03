import { describe, expect, test } from "bun:test";

import { EventType } from "@ag-ui/core";
import type { Event } from "@google/adk";

import { createAgUiMapper } from "./sessions-ag-ui";

type Part = Record<string, unknown>;
const event = (id: string, author: string, parts: Part[], role = "model") =>
  ({ id, author, content: { role, parts } }) as unknown as Event;

describe("AG-UI mapper", () => {
  test("model text becomes one text message", () => {
    const { map } = createAgUiMapper();
    expect(map(event("e1", "agent", [{ text: "hello" }]))).toEqual([
      { type: EventType.TEXT_MESSAGE_START, messageId: "e1-text-0", role: "assistant" },
      { type: EventType.TEXT_MESSAGE_CONTENT, messageId: "e1-text-0", delta: "hello" },
      { type: EventType.TEXT_MESSAGE_END, messageId: "e1-text-0" },
    ]);
  });

  test("an event with two text parts gets two distinct message ids", () => {
    const { map } = createAgUiMapper();
    const ids = map(event("e1", "agent", [{ text: "a" }, { text: "b" }]))
      .filter((e) => e.type === EventType.TEXT_MESSAGE_START)
      .map((e) => (e as { messageId: string }).messageId);
    expect(ids).toEqual(["e1-text-0", "e1-text-1"]);
  });

  test("empty text and thought parts are skipped", () => {
    const { map } = createAgUiMapper();
    expect(map(event("e1", "agent", [{ text: "" }, { text: "hmm", thought: true }]))).toEqual([]);
  });

  test("the text of a user event is skipped", () => {
    const { map } = createAgUiMapper();
    expect(map(event("e1", "user", [{ text: "hi" }], "user"))).toEqual([]);
  });

  test("a function call is started, given its args and ended, with its own id", () => {
    const { map } = createAgUiMapper();
    expect(
      map(event("e1", "agent", [{ functionCall: { id: "c1", name: "search", args: { q: "x" } } }])),
    ).toEqual([
      { type: EventType.TOOL_CALL_START, toolCallId: "c1", toolCallName: "search" },
      { type: EventType.TOOL_CALL_ARGS, toolCallId: "c1", delta: '{"q":"x"}' },
      { type: EventType.TOOL_CALL_END, toolCallId: "c1" },
    ]);
  });

  test("a function call without an id gets a synthetic one and empty args", () => {
    const { map } = createAgUiMapper();
    const [start, args] = map(event("e1", "agent", [{ functionCall: { name: "search" } }]));
    expect(start).toMatchObject({ toolCallId: "e1-tool-0", toolCallName: "search" });
    expect(args).toMatchObject({ delta: "{}" });
  });

  test("a response is linked to its call by id, or else by name", () => {
    const { map } = createAgUiMapper();
    map(event("e1", "agent", [{ functionCall: { id: "c1", name: "search" } }]));
    expect(
      map(
        event("e2", "agent", [{ functionResponse: { id: "c1", name: "x", response: { n: 1 } } }]),
      ),
    ).toEqual([
      {
        type: EventType.TOOL_CALL_RESULT,
        messageId: "e2-result-0",
        toolCallId: "c1",
        content: '{"n":1}',
      },
    ]);
    map(event("e3", "agent", [{ functionCall: { name: "lookup" } }]));
    expect(
      map(event("e4", "agent", [{ functionResponse: { name: "lookup", response: "ok" } }])),
    ).toMatchObject([
      { type: EventType.TOOL_CALL_RESULT, toolCallId: "e3-tool-0", content: '"ok"' },
    ]);
  });

  test("a user-role event carrying only a function response still emits the result", () => {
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

  test("an event that was already mapped emits nothing", () => {
    const { map } = createAgUiMapper();
    const e = event("e1", "agent", [{ text: "hello" }]);
    expect(map(e)).toHaveLength(3);
    expect(map(e)).toEqual([]);
  });
});
