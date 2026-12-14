import { expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Card, CardIcon } from "./card";

// The class list of the first element, with the `&` and `>` the renderer escapes in markup put back.
const classes = (node: React.ReactNode) =>
  / class="([^"]*)"/
    .exec(renderToStaticMarkup(node))?.[1]
    ?.replaceAll("&amp;", "&")
    .replaceAll("&gt;", ">")
    .split(" ") ?? [];

test("a Card is on the surface, with no layer or hover fill by default", () => {
  const list = classes(<Card />);
  expect(list).toContain("bg-sidebar");
  expect(list).toContain("relative");
  expect(list).not.toContain("hover:bg-accent/30");
  expect(list).not.toContain("z-10");
});

test("interactive adds the hover fill", () => {
  expect(classes(<Card interactive />)).toContain("hover:bg-accent/30");
});

test("layered sits the card above a LayerFooter and pads its last content", () => {
  const list = classes(<Card layered />);
  expect(list).toContain("z-10");
  expect(list).toContain("pb-0");
  expect(list).toContain("[&>[data-slot=card-content]:last-child]:pb-(--card-spacing)");
});

test("a className is merged after the block's classes and the Card keeps its slot", () => {
  const html = renderToStaticMarkup(<Card className="w-96" />);
  expect(html).toContain('data-slot="card"');
  expect(classes(<Card className="w-96" />).at(-1)).toBe("w-96");
});

test("CardIcon is the tinted corner tile and takes its tone", () => {
  const html = renderToStaticMarkup(<CardIcon tone="bg-success/10 text-success">i</CardIcon>);
  expect(html).toContain('data-slot="card-icon"');
  expect(html).toContain("absolute");
  expect(html).toContain("bg-success/10 text-success");
});
