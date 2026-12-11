import { expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { ReasoningEffortPicker } from "./reasoning-effort-picker";

test("the picker shows Default when no effort is chosen, and the chosen one otherwise", () => {
  const none = renderToStaticMarkup(<ReasoningEffortPicker onChange={() => {}} />);
  expect(none).toContain('aria-label="Reasoning effort"');
  expect(none).toContain("Default");
  const chosen = renderToStaticMarkup(<ReasoningEffortPicker value="xhigh" onChange={() => {}} />);
  expect(chosen).toContain("Extra high");
  expect(chosen).not.toContain(">Default<");
});

test("the picker can be disabled", () => {
  expect(renderToStaticMarkup(<ReasoningEffortPicker disabled onChange={() => {}} />)).toMatch(
    /disabled/,
  );
});
