import { expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { AgentValue, ReasoningTrace, SearchTrace, SubagentTrace, ToolTrace } from "./agent-trace";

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

test("a tool call reads Called <name> once it has a result and hides empty {} args", () => {
  const html = renderToStaticMarkup(
    <ToolTrace name="search_docs" args={{ q: "x" }} response={{ ok: true }} />,
  );
  expect(html).toContain("Called search_docs");

  const emptyArgs = renderToStaticMarkup(<ToolTrace name="get_facts" args={{}} />);
  expect(emptyArgs).toContain("Called get_facts");
  expect(emptyArgs).toContain("No arguments");
  expect(emptyArgs).not.toContain("aria-expanded");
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

test("a call whose result is an error is a failed step with the error in a destructive block", () => {
  const html = renderToStaticMarkup(
    <ToolTrace name="x" args={{ q: 1 }} response={{ error: "boom" }} defaultOpen />,
  );
  expect(html).toContain('data-status="error"');
  expect(html).toContain("Failed x");
  expect(html).toContain('data-variant="destructive"');
  expect(html).toContain("boom");
  expect(html).not.toContain("Called x");
});

test("a failed call with a label says so after the label", () => {
  const html = renderToStaticMarkup(
    <ToolTrace name="x" label="Result of x" response={{ error: "e" }} />,
  );
  expect(html).toContain("Result of x (failed)");
});

test("a pending call that was interrupted did not finish and does not run", () => {
  const html = renderToStaticMarkup(<ToolTrace name="x" pending interrupted />);
  expect(html).toContain("x did not finish");
  expect(html).toContain('data-status="error"');
  expect(html).not.toContain('data-status="running"');
  expect(renderToStaticMarkup(<ToolTrace name="x" pending />)).toContain('data-status="running"');
});

test("an interrupted call with a label says so after the label", () => {
  const html = renderToStaticMarkup(<ToolTrace name="x" label="Result of x" interrupted />);
  expect(html).toContain("Result of x (did not finish)");
});

test("a delegation that failed reads Delegation to <agent> failed with its error", () => {
  const html = renderToStaticMarkup(
    <SubagentTrace job="poets" agent="haiku" response={{ error: "no model" }} />,
  );
  expect(html).toContain("Delegation to haiku failed");
  expect(html).toContain("poets");
  expect(html).toContain('data-status="error"');
});

test("a delegation that was interrupted did not finish", () => {
  const html = renderToStaticMarkup(
    <SubagentTrace job="poets" agent="haiku" pending interrupted />,
  );
  expect(html).toContain("Delegation to haiku did not finish");
  expect(html).not.toContain('data-status="running"');
});

test("a running thought shows its text, a finished one is closed unless asked to open", () => {
  expect(renderToStaticMarkup(<ReasoningTrace text="weighing options" running />)).toContain(
    "weighing options",
  );
  expect(renderToStaticMarkup(<ReasoningTrace text="weighing options" />)).not.toContain(
    "weighing options",
  );
  expect(renderToStaticMarkup(<ReasoningTrace text="weighing options" defaultOpen />)).toContain(
    "weighing options",
  );
});

const found = {
  results: [
    { title: "Alpha docs", url: "https://example.com/alpha" },
    { title: "Beta", url: "https://docs.example.org/beta" },
  ],
};

test("a finished web search reads what was searched and how many sources it found", () => {
  const html = renderToStaticMarkup(<SearchTrace query="x" response={found} />);
  expect(html).toContain("Searched the web for “x”");
  expect(html).toContain("2 sources");
});

test("a web search without a query reads Searched the web", () => {
  const html = renderToStaticMarkup(<SearchTrace response={found} />);
  expect(html).toContain("Searched the web");
  expect(html).not.toContain(" for ");
});

test("an open web search lists its sources as links that open in a new tab", () => {
  const html = renderToStaticMarkup(<SearchTrace query="x" response={found} defaultOpen />);
  expect(html).toContain('href="https://example.com/alpha"');
  expect(html).toContain("Alpha docs");
  expect(html).toContain("docs.example.org");
  expect(html).toContain('target="_blank"');
  expect(html).toContain('rel="noreferrer"');
  expect(html).toContain("(opens in a new tab)");
});

test("a source that is not an http or https link is not a link", () => {
  const html = renderToStaticMarkup(
    <SearchTrace
      query="x"
      response={{ results: [{ title: "Bad", url: "javascript:alert(1)" }] }}
      defaultOpen
    />,
  );
  expect(html).not.toContain("javascript:");
  expect(html).not.toContain("<a ");
});

test("a web search with one source says source, with none has nothing to open", () => {
  const one = renderToStaticMarkup(
    <SearchTrace query="x" response={{ results: [found.results[0]] }} />,
  );
  expect(one).toContain("1 source");
  expect(one).not.toContain("1 sources");
  const none = renderToStaticMarkup(<SearchTrace query="x" response={{ results: [] }} />);
  expect(none).toContain("0 sources");
  expect(none).not.toContain("aria-expanded");
});

test("a running web search reads Searching the web, an interrupted one did not finish", () => {
  const running = renderToStaticMarkup(<SearchTrace query="x" pending />);
  expect(running).toContain("Searching the web");
  expect(running).toContain('data-status="running"');
  const stopped = renderToStaticMarkup(<SearchTrace query="x" interrupted />);
  expect(stopped).toContain("Web search did not finish");
  expect(stopped).not.toContain('data-status="running"');
});

test("a web search that errored says it failed and shows the code", () => {
  const html = renderToStaticMarkup(
    <SearchTrace query="x" response={{ error: "web_search_not_configured" }} defaultOpen />,
  );
  expect(html).toContain("Failed to search the web");
  expect(html).toContain("web_search_not_configured");
  expect(html).toContain('data-status="error"');
});
