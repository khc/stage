import { expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { AlertDialogFooter } from "./alert-dialog";
import { DialogFooter } from "./dialog";

for (const [name, footer] of [
  ["DialogFooter", <DialogFooter key="d">ok</DialogFooter>],
  ["AlertDialogFooter", <AlertDialogFooter key="a">ok</AlertDialogFooter>],
] as const) {
  test(`${name} puts a rounded, shadowed edge in the dialog colour over its darkened strip`, () => {
    const cls = /class="([^"]*)"/.exec(renderToStaticMarkup(footer))?.[1] ?? "";
    expect(cls).toContain("border-t-0");
    expect(cls).toContain("before:rounded-b-xl");
    expect(cls).toContain("before:bg-sidebar");
    expect(cls).toContain("before:shadow-sm");
    expect(cls).toContain("bg-black/3");
    expect(cls).toContain("before:border-b");
    expect(cls).toContain("before:border-foreground/8");
    // The strip covers the footer's top 16px: pull up over the popup gap and pad twice as much.
    expect(cls).toContain("-mt-4");
    expect(cls).toContain("pt-8");
  });
}
