import { expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Card, CardContent, CardFooter } from "./card";

const classOf = (html: string, slot: string) =>
  new RegExp(`data-slot="${slot}"[^>]*class="([^"]*)"|class="([^"]*)"[^>]*data-slot="${slot}"`)
    .exec(html)
    ?.slice(1)
    .find(Boolean)
    ?.replaceAll("&amp;", "&") ?? "";

test("a card body followed by a footer is a rounded block over the footer's grey", () => {
  const html = renderToStaticMarkup(
    <Card>
      <CardContent>rows</CardContent>
      <CardFooter>count</CardFooter>
    </Card>,
  );
  const body = classOf(html, "card-content");
  expect(body).toContain("has-[+[data-slot=card-footer]]:rounded-b-xl");
  expect(body).toContain("has-[+[data-slot=card-footer]]:overflow-hidden");
  expect(body).toContain("has-[+[data-slot=card-footer]]:pb-(--card-gap)");
  const footer = classOf(html, "card-footer");
  expect(footer).toContain(
    "[[data-slot=card-content]+&]:-mt-[calc(var(--card-gap)+var(--card-spacing))]",
  );
  expect(footer).toContain("[[data-slot=card-content]+&]:border-t-0");
});

test("a footer keeps its own top border and spacing unless a card body precedes it", () => {
  const footer = classOf(renderToStaticMarkup(<CardFooter>count</CardFooter>), "card-footer");
  expect(footer).toContain("border-t");
  expect(footer).toContain("p-(--card-spacing)");
  expect(footer).not.toMatch(/(^|\s)-mt-/);
});

test("a card's gap is the --card-gap variable, which defaults to the spacing and can be zeroed", () => {
  const plain = classOf(renderToStaticMarkup(<Card>x</Card>), "card");
  expect(plain).toContain("gap-(--card-gap)");
  expect(plain).toContain("[--card-gap:var(--card-spacing)]");
  const flush = classOf(renderToStaticMarkup(<Card className="[--card-gap:0px]">x</Card>), "card");
  expect(flush).toContain("[--card-gap:0px]");
  expect(flush).not.toContain("[--card-gap:var(--card-spacing)]");
});
