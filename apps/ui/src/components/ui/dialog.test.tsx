import { expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { AlertDialogFooter } from "./alert-dialog";
import { DialogFooter } from "./dialog";

for (const [name, footer] of [
  ["DialogFooter", <DialogFooter key="d">ok</DialogFooter>],
  ["AlertDialogFooter", <AlertDialogFooter key="a">ok</AlertDialogFooter>],
] as const) {
  test(`${name} puts a rounded popup-coloured edge over its grey`, () => {
    const cls = /class="([^"]*)"/.exec(renderToStaticMarkup(footer))?.[1] ?? "";
    expect(cls).toContain("border-t-0");
    expect(cls).toContain("before:rounded-b-xl");
    expect(cls).toContain("before:bg-popover");
    expect(cls).toContain("before:border-b");
    expect(cls).toContain("before:border-border");
    // The strip covers the footer's top 16px: pull up over the popup gap and pad twice as much.
    expect(cls).toContain("-mt-4");
    expect(cls).toContain("pt-8");
  });
}
