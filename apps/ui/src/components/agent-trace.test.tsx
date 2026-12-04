import { expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { AgentValue, SubagentTrace, ToolTrace } from "./agent-trace";

test("a finished delegation reads Delegated to <agent> with its job", () => {
  const html = renderToStaticMarkup(
    <SubagentTrace
      job="poet-agents"
      agent="haiku-poet"
      args={{ topic: "autumn" }}
      response={{ result: "Leaves fall" }}
    />,
  );
  expect(html).toContain("Delegated to haiku-poet");
  expect(html).toContain("poet-agents");
});

test("a running delegation reads Delegating to <agent>", () => {
  const html = renderToStaticMarkup(<SubagentTrace job="poet-agents" agent="haiku-poet" pending />);
  expect(html).toContain("Delegating to haiku-poet");
  expect(html).toContain('data-status="running"');
});

test("a tool call reads Called <name> once it has a result", () => {
  const html = renderToStaticMarkup(
    <ToolTrace name="search_docs" args={{ q: "x" }} response={{ ok: true }} />,
  );
  expect(html).toContain("Called search_docs");
});

const poem = JSON.stringify({ poem: "## Winter\n\nCold wind blows\nSnow blankets the ground" });

test("a result that is a JSON string is shown as the Markdown it carries, not as escaped JSON", () => {
  const html = renderToStaticMarkup(<AgentValue value={poem} markdown />);
  expect(html).toContain("<h2");
  expect(html).toContain("Winter");
  expect(html).not.toContain("&quot;poem&quot;");
  expect(html).not.toContain("\\n");
});

test("a request that is a JSON string with one text field is shown as that text", () => {
  const html = renderToStaticMarkup(<AgentValue value='{"topic":"zima"}' />);
  expect(html).toContain("zima");
  expect(html).not.toContain("&quot;topic&quot;");
});

test("a value with several fields stays structured", () => {
  const html = renderToStaticMarkup(<AgentValue value='{"a":"x","b":"y"}' markdown />);
  expect(html).toContain("&quot;a&quot;");
});
