import { expect, test } from "bun:test";

import { EventType, type AGUIEvent } from "@ag-ui/core";

import { initialAgUiState, reduceAgUi } from "./assistant-ag-ui";
import {
  fresh,
  isNewEnd,
  reduceStored,
  scopeKey,
  shouldRetryResume,
  stateForScope,
} from "./use-ag-ui-session";

const started = (startedAt: number) =>
  ({
    type: EventType.RUN_STARTED,
    threadId: "s1",
    runId: "r",
    metadata: { status: "succeeded", startedAt },
  }) as unknown as AGUIEvent;

test("scopeKey needs both a task and a session", () => {
  expect(scopeKey("t1", "s1")).toBe("t1/s1");
  expect(scopeKey("t1", null)).toBeNull();
  expect(scopeKey("", "s1")).toBeNull();
});

test("stateForScope shows the state only to the scope it was built for", () => {
  const state = reduceAgUi(initialAgUiState, started(1));
  expect(stateForScope(state, "t1/s1", "t1/s1")).toBe(state);
  expect(stateForScope(state, "t1/s1", "t1/s2")).toBe(initialAgUiState);
  expect(stateForScope(state, "t1/s1", null)).toBe(initialAgUiState);
});

test("a run that was seen stays seen through a reconnect's replayed start", () => {
  const state = reduceAgUi(initialAgUiState, started(1));
  const replayed = reduceAgUi(stateForScope(state, "t1/s1", "t1/s1"), started(1));
  expect(replayed.run).toEqual({ status: "succeeded", startedAt: 1 });
  expect(replayed).toBe(state);
});

test("shouldRetryResume reopens a closed stream only while a resumed run is awaited", () => {
  expect(shouldRetryResume(true, true)).toBe(true);
  expect(shouldRetryResume(true, false)).toBe(false);
  expect(shouldRetryResume(false, true)).toBe(false);
});

test("isNewEnd ignores the replay of a run whose end was already seen", () => {
  expect(isNewEnd(undefined, 5)).toBe(true);
  expect(isNewEnd(5, 5)).toBe(false);
  expect(isNewEnd(5, 9)).toBe(true);
  expect(isNewEnd(5, undefined)).toBe(true);
});

test("reduceStored starts a scope fresh, and counts ends, reopens and errors per scope", () => {
  let stored = reduceStored(fresh("t/a"), { scope: "t/a", type: "end" });
  expect(stored).toMatchObject({ closed: true, closes: 1 });
  stored = reduceStored(stored, { scope: "t/a", type: "end" });
  expect(stored.closes).toBe(2);
  stored = reduceStored(stored, { scope: "t/a", type: "reopen" });
  expect(stored).toMatchObject({ closed: false, closes: 2 });
  stored = reduceStored(stored, { scope: "t/a", type: "error" });
  expect(stored.error).toBe(true);
  // A run start clears the error; the events of a batch fold in order.
  stored = reduceStored(stored, { scope: "t/a", type: "events", events: [started(3)] });
  expect(stored).toMatchObject({ error: false });
  expect(stored.state.run).toEqual({ status: "succeeded", startedAt: 3 });
  // Another scope never sees the first one's flags or state.
  expect(reduceStored(stored, { scope: "t/b", type: "reopen" })).toEqual(fresh("t/b"));
  expect(reduceStored(stored, { scope: "t/b", type: "error" })).toMatchObject({
    scope: "t/b",
    error: true,
    closes: 0,
    state: initialAgUiState,
  });
});
