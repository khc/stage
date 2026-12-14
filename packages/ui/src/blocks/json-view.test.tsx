import { expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { JsonView } from "./json-view";

test("JsonView renders Copy JSON and Collapse all controls when toolbar is enabled for nested JSON", () => {
  const html = renderToStaticMarkup(
    <JsonView value={{ circuits: [{ id: "s1:0", status: "ok" }] }} toolbar />,
  );

  expect(html).toContain('aria-label="Collapse all"');
  expect(html).toContain('aria-label="Copy JSON"');
});

test("JsonView hides Copy JSON when showCopy is false and omits toolbar for flat objects without copy", () => {
  const nestedNoCopy = renderToStaticMarkup(
    <JsonView value={{ circuits: [{ id: "s1:0" }] }} toolbar showCopy={false} />,
  );
  expect(nestedNoCopy).toContain('aria-label="Collapse all"');
  expect(nestedNoCopy).not.toContain('aria-label="Copy JSON"');

  const flatNoCopy = renderToStaticMarkup(
    <JsonView value={{ systemId: "s1", language: "pl" }} toolbar showCopy={false} />,
  );
  expect(flatNoCopy).not.toContain('aria-label="Collapse all"');
  expect(flatNoCopy).not.toContain('aria-label="Copy JSON"');
});
