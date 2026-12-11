import { expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Activity } from "./assistant-activity";
import type { ChatTurn } from "./assistant-model";

// No router or query client here, so no turn has a paired run: stepState covers that path.
const turn = (tools: Extract<ChatTurn, { kind: "assistant" }>["tools"]) => ({
  id: "a",
  kind: "assistant" as const,
  textSegments: [],
  tools,
  thoughts: [],
  a2ui: [],
});

test("a call still pending in a turn that ended did not finish", () => {
  const html = renderToStaticMarkup(
    <Activity turn={turn([{ id: "t", name: "search_docs", pending: true }])} />,
  );
  expect(html).toContain("search_docs did not finish");
  expect(html).not.toContain('data-status="running"');
});

test("a call pending in the active turn is running", () => {
  const html = renderToStaticMarkup(
    <Activity turn={turn([{ id: "t", name: "search_docs", pending: true }])} active />,
  );
  expect(html).toContain("Calling search_docs");
  expect(html).toContain('data-status="running"');
});

test("a call whose result is an error is a failed step", () => {
  const html = renderToStaticMarkup(
    <Activity
      turn={turn([{ id: "t", name: "search_docs", pending: false, response: { error: "boom" } }])}
    />,
  );
  expect(html).toContain("Failed search_docs");
});

test("a search_web call is a web search step, any other tool stays a tool call", () => {
  const search = renderToStaticMarkup(
    <Activity
      turn={turn([
        {
          id: "t",
          name: "search_web",
          args: { query: "alien" },
          response: { results: [{ title: "A", url: "https://example.com" }] },
          pending: false,
        },
      ])}
    />,
  );
  expect(search).toContain("Searched the web for “alien”");
  expect(search).toContain("1 source");
  const other = renderToStaticMarkup(
    <Activity turn={turn([{ id: "t", name: "lookup", response: { ok: true }, pending: false }])} />,
  );
  expect(other).toContain("Called lookup");
});
