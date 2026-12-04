import { expect, test } from "bun:test";

import type { ActionPayload } from "@a2ui/web_core/v1_0";

import { a2uiActionText, formatA2uiAction, parseA2uiAction, userTurnText } from "./a2ui-action";

const action = (extra: Partial<ActionPayload> = {}): ActionPayload => ({
  name: "submit_name",
  surfaceId: "form",
  sourceComponentId: "send",
  timestamp: "2026-12-03T10:00:00.000Z",
  context: { name: "Ada" },
  ...extra,
});

test("an action is sent as one line of JSON that parses back to its label", () => {
  const text = formatA2uiAction(action({ userMessage: "Send name" }));
  expect(text).not.toContain("\n");
  expect(JSON.parse(text)).toEqual({
    version: "1.0",
    action: action({ userMessage: "Send name" }),
  });
  expect(parseA2uiAction(text)).toEqual({ label: "submit_name: Send name" });
});

test("the label is the action name alone when there is no user message", () => {
  expect(parseA2uiAction(formatA2uiAction(action()))).toEqual({ label: "submit_name" });
  expect(parseA2uiAction(formatA2uiAction(action({ userMessage: "  " })))).toEqual({
    label: "submit_name",
  });
});

test("text that is not exactly an action is left alone", () => {
  for (const text of [
    "hello",
    "{}",
    "[1]",
    '{"version":"1.0"}',
    '{"version":"0.9","action":{"name":"x"}}',
    '{"version":"1.0","action":{"name":""}}',
    '{"version":"1.0","action":{"name":"x"},"more":1}',
    '{"version":"1.0","action":"x"}',
    '{"not json',
  ]) {
    expect(parseA2uiAction(text)).toBeUndefined();
    expect(userTurnText(text)).toBe(text);
  }
});

test("a user turn that is an action reads as its label", () => {
  expect(userTurnText(formatA2uiAction(action({ userMessage: "Send name" })))).toBe(
    "submit_name: Send name",
  );
});

test("a click while a run is going sends nothing", () => {
  expect(a2uiActionText(action(), { running: true })).toBeUndefined();
  expect(a2uiActionText(action(), { running: false })).toBe(formatA2uiAction(action()));
});
