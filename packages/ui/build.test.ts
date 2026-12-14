import { afterEach, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { restoreLocalStorage, stubLocalStorage } from "./src/test-utils";

const pkgDir = import.meta.dir;
const distDir = join(pkgDir, "dist");
const srcDir = join(pkgDir, "src");

function walkFiles(dir: string, acc: string[] = []): string[] {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, acc);
    else acc.push(full);
  }
  return acc;
}

afterEach(restoreLocalStorage);

test("dist/ contains compiled ESM JS, .d.ts, and theme CSS outputs", () => {
  const expected = [
    "index.js",
    "index.d.ts",
    "components/table.js",
    "components/table.d.ts",
    "components/card.js",
    "components/card.d.ts",
    "components/sidebar.js",
    "components/sidebar.d.ts",
    "blocks/data-table.js",
    "blocks/data-table.d.ts",
    "blocks/confirm-delete.js",
    "blocks/confirm-delete.d.ts",
    "theme/index.js",
    "theme/index.d.ts",
    "theme/styles.css",
    "theme/stage.css",
    "theme/violet.css",
    "theme/mono.css",
    "hooks/use-mobile.js",
    "hooks/use-mobile.d.ts",
    "lib/utils.js",
    "lib/utils.d.ts",
  ];
  for (const rel of expected) {
    expect(existsSync(join(distDir, rel)), rel).toBe(true);
  }
});

test("every package.json export resolves to dist/ and never references ./src/", () => {
  const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")) as {
    exports: Record<string, string | { types: string; import: string }>;
  };

  for (const [subpath, target] of Object.entries(pkg.exports)) {
    const paths = typeof target === "string" ? [target] : [target.types, target.import];
    for (const p of paths) {
      expect(p, subpath).toStartWith("./dist/");
      expect(p, subpath).not.toContain("/src/");
      if (!p.includes("*")) {
        expect(existsSync(join(pkgDir, p)), `${subpath} -> ${p}`).toBe(true);
      } else {
        // Expand wildcard against src/ to ensure every matching module exists in dist/
        const srcSubdir = p.replace("./dist/", "").split("*")[0]!;
        const ext = p.split("*")[1]!;
        const sourceFiles = readdirSync(join(srcDir, srcSubdir)).filter(
          (f) =>
            !f.includes(".test.") &&
            !f.endsWith(".d.ts") &&
            (f.endsWith(".ts") || f.endsWith(".tsx") || f.endsWith(".css")),
        );
        expect(sourceFiles.length, subpath).toBeGreaterThan(0);
        for (const f of sourceFiles) {
          if (ext === ".css" && !f.endsWith(".css")) continue;
          if (ext !== ".css" && f.endsWith(".css")) continue;
          const stem = f.replace(/\.(tsx?|css)$/, "");
          const distRel = p.replace("*", stem);
          expect(existsSync(join(pkgDir, distRel)), `${subpath} -> ${distRel}`).toBe(true);
        }
      }
    }
  }
});

test("zero .d.ts files in dist/ leak @/ path aliases or CSS module types", () => {
  const dtsFiles = walkFiles(distDir).filter((f) => f.endsWith(".d.ts"));
  expect(dtsFiles.length).toBeGreaterThan(40);
  for (const file of dtsFiles) {
    const text = readFileSync(file, "utf8");
    expect(text, file).not.toMatch(/from\s+["']@\//);
    expect(text, file).not.toMatch(/import\(["']@\//);
    expect(text, file).not.toContain("@fontsource-variable/");
  }
});

test("dist/theme/styles.css puts @import before @source and includes palettes and UI font", () => {
  const css = readFileSync(join(distDir, "theme/styles.css"), "utf8");
  expect(css).toContain('@import "./stage.css";');
  expect(css).toContain('@import "@fontsource-variable/plus-jakarta-sans";');
  expect(css).toContain('@source "..";');
  expect(css.lastIndexOf("@import")).toBeLessThan(css.indexOf('@source "..";'));
});

test("compiled JS keeps external dependencies bare, uses production jsx-runtime, and omits @tanstack/react-query", () => {
  const jsFiles = walkFiles(distDir).filter((f) => f.endsWith(".js"));
  expect(jsFiles.length).toBeGreaterThan(40);
  const allJs = jsFiles.map((f) => readFileSync(f, "utf8")).join("\n");

  expect(allJs).toContain('"cn"');
  expect(allJs).toContain('"react"');
  expect(allJs).toContain('"react/jsx-runtime"');
  expect(allJs).not.toContain("react/jsx-dev-runtime");
  expect(allJs).not.toContain("jsxDEV");
  expect(allJs).toContain('"@base-ui/react/');
  expect(allJs).toContain('"lucide-react"');
  expect(allJs).not.toContain("react.development.js");
  expect(allJs).not.toContain("@tanstack/react-query");
});

test("compiled dist/ renders under NODE_ENV=production without jsxDEV errors", () => {
  const proc = Bun.spawnSync(
    [
      "bun",
      "-e",
      `
      import { createElement } from "react";
      import { renderToStaticMarkup } from "react-dom/server";
      import { ThemeProvider } from "./dist/theme/index.js";
      import { Card, CardContent } from "./dist/components/card.js";
      import { Toaster } from "./dist/components/sonner.js";
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: { getItem: () => null, setItem: () => {} },
      });
      const html = renderToStaticMarkup(
        createElement(
          ThemeProvider,
          null,
          createElement(Card, null, createElement(CardContent, null, "ok")),
          createElement(Toaster),
        ),
      );
      if (!html.includes("ok")) throw new Error("Missing rendered content");
      `,
    ],
    {
      cwd: pkgDir,
      env: { ...process.env, NODE_ENV: "production" },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  expect(proc.exitCode, proc.stderr.toString()).toBe(0);
});

test("splitting shares ThemeProviderContext across dist/theme/index.js and dist/components/sonner.js", async () => {
  stubLocalStorage();
  const { ThemeProvider } = await import("./dist/theme/index.js");
  const { Toaster } = await import("./dist/components/sonner.js");
  const html = renderToStaticMarkup(createElement(ThemeProvider, null, createElement(Toaster)));
  expect(html).toBeDefined();
});

test("bun pm pack --dry-run includes dist/, package.json, README.md, LICENSE and excludes src/ and tests", () => {
  const proc = Bun.spawnSync(["bun", "pm", "pack", "--dry-run"], {
    cwd: pkgDir,
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(proc.exitCode, proc.stderr.toString()).toBe(0);
  const output = `${proc.stdout.toString()}\n${proc.stderr.toString()}`;
  for (const required of [
    "dist/index.js",
    "dist/index.d.ts",
    "dist/theme/styles.css",
    "package.json",
    "README.md",
    "LICENSE",
  ]) {
    expect(output, required).toContain(required);
  }
  expect(output).not.toMatch(/(?:^|\s)src\//m);
  expect(output).not.toContain(".test.");
});
