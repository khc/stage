import { expect, test } from "bun:test";

import {
  RENDER_UI_CATALOG_ID,
  RENDER_UI_COMPONENTS,
  RENDER_UI_EXAMPLE,
  RENDER_UI_INSTRUCTION,
  RENDER_UI_TOOL,
  createRenderUiTool,
} from "./render-ui";

const run = (messages: unknown) =>
  createRenderUiTool().runAsync({
    args: { messages },
    toolContext: undefined as never,
  }) as Promise<{
    messages?: Record<string, unknown>[];
    error?: string;
    detail?: string;
  }>;

const create = (surfaceId = "s1", extra: Record<string, unknown> = {}) => ({
  version: "1.0",
  createSurface: { surfaceId, catalogId: "ignored", ...extra },
});
const update = (components: unknown[], surfaceId = "s1") => ({
  version: "1.0",
  updateComponents: { surfaceId, components },
});
const text = (value: unknown, id = "root") => ({ id, component: "Text", text: value });
const invalid = async (messages: unknown, detail?: RegExp) => {
  const result = await run(messages);
  expect(result.error).toBe("invalid_a2ui");
  expect(result.messages).toBeUndefined();
  if (detail) expect(result.detail).toMatch(detail);
};

test("names the tool and lists the seven components", () => {
  expect(RENDER_UI_TOOL).toBe("render_ui");
  expect(createRenderUiTool().name).toBe(RENDER_UI_TOOL);
  expect(RENDER_UI_COMPONENTS).toEqual([
    "Text",
    "Column",
    "Row",
    "Card",
    "Divider",
    "Button",
    "TextField",
  ]);
});

test("a createSurface and an updateComponents with a root pass, with the catalog id forced", async () => {
  const result = await run([create(), update([text("Hello")])]);
  expect(result.error).toBeUndefined();
  expect(result.messages).toEqual([
    { version: "1.0", createSurface: { surfaceId: "s1", catalogId: RENDER_UI_CATALOG_ID } },
    update([text("Hello")]),
  ]);
});

test("components in createSurface and a data model update pass", async () => {
  const result = await run([
    create("s1", { components: [text("Hi")], dataModel: { name: "x" } }),
    { version: "1.0", updateDataModel: { surfaceId: "s1", path: "/name", value: "Ada" } },
    { version: "1.0", deleteSurface: { surfaceId: "s1" } },
  ]);
  expect(result.error).toBeUndefined();
  expect(result.messages).toHaveLength(3);
});

test("an update with no createSurface in the same call passes", async () => {
  expect((await run([update([text("again")])])).error).toBeUndefined();
});

test("the envelope must be exactly one known payload with version 1.0", async () => {
  await invalid([], /1 to 50/);
  await invalid(
    Array.from({ length: 51 }, () => update([text("x")])),
    /1 to 50/,
  );
  await invalid(
    [{ ...create(), updateComponents: { surfaceId: "s1", components: [] } }],
    /exactly one/,
  );
  await invalid([{ ...create(), version: "0.9" }], /version/);
  await invalid([{ version: "1.0", callRendererFunction: {} }], /exactly one/);
  await invalid([{ version: "1.0", deleteSurface: {} }], /surfaceId/);
  await invalid(
    [{ version: "1.0", createSurface: { surfaceId: "s1", sendDataModel: true } }],
    /sendDataModel/,
  );
});

test("a createSurface needs a root component in the same call", async () => {
  await invalid([create(), update([text("x", "title")])], /root/);
});

test("only the seven components and their own properties are accepted", async () => {
  await invalid(
    [create(), update([{ id: "root", component: "Image", url: "https://e.example/a.png" }])],
    /Image/,
  );
  await invalid([create(), update([{ ...text("x"), url: "https://e.example" }])], /url/);
  await invalid([create(), update([{ component: "Text", text: "no id" }])], /id/);
});

test("component ids must be identifiers: the renderer rejects a hyphen", async () => {
  await invalid([create(), update([text("x", "go-label")])], /identifier/);
  await invalid([create(), update([text("x", "go label")])], /identifier/);
  expect(
    (await run([create(), update([text("x"), text("y", "_go_label2")])])).error,
  ).toBeUndefined();
});

test("the payload is limited to 64 KiB", async () => {
  await invalid([create(), update([text("x".repeat(70_000))])], /64 KiB/);
});

test("text with Markdown image or link syntax or an HTML tag is rejected", async () => {
  await invalid([create(), update([text("![x](https://e.example/p.png)")])], /Markdown|HTML/);
  await invalid([create(), update([text("see [here](https://e.example)")])], /Markdown|HTML/);
  await invalid([create(), update([text("<img src=x>")])], /Markdown|HTML/);
  await invalid(
    [
      {
        version: "1.0",
        updateDataModel: { surfaceId: "s1", path: "/a", value: "![x](https://e.example)" },
      },
    ],
    /Markdown|HTML/,
  );
});

test("function calls and function bindings are rejected, event actions pass", async () => {
  const button = (action: unknown) => ({
    id: "root",
    component: "Button",
    child: "label",
    action,
  });
  const label = text("Go", "label");
  await invalid(
    [
      create(),
      update([
        button({ functionCall: { call: "openUrl", args: { url: "https://e.example" } } }),
        label,
      ]),
    ],
    /functionCall|function/,
  );
  await invalid([create(), update([text({ call: "formatDate", args: {} })])], /function/);
  await invalid([create(), update([text({ "@call": "openUrl", args: {} })])], /function/);
  await invalid(
    [create(), update([button({ event: { name: "go" }, functionCall: {} }), label])],
    /action/,
  );
  await invalid([create(), update([button("go"), label])], /action/);
  const ok = await run([
    create(),
    update([
      button({ event: { name: "go", userMessage: "Go", context: { who: { "@path": "/who" } } } }),
      label,
    ]),
  ]);
  expect(ok.error).toBeUndefined();
});

test("the example in the instruction passes validation", async () => {
  expect((await run(RENDER_UI_EXAMPLE)).error).toBeUndefined();
  expect(RENDER_UI_INSTRUCTION).toContain(RENDER_UI_TOOL);
  expect(RENDER_UI_INSTRUCTION).toContain('"action"');
  expect(RENDER_UI_INSTRUCTION).toContain("sourceComponentId");
  expect(RENDER_UI_INSTRUCTION).toContain(JSON.stringify(RENDER_UI_EXAMPLE));
});

test("the function declaration has no open object schema, which Gemini rejects", () => {
  // oxlint-disable-next-line no-underscore-dangle -- the only way to read the declaration ADK sends
  const declaration = createRenderUiTool()._getDeclaration();
  expect(JSON.stringify(declaration)).not.toContain("additionalProperties");
});

const button = (event: unknown, id = "root") => ({
  id,
  component: "Button",
  child: "label",
  action: { event },
});
const label = text("Go", "label");
const openUrl = { "@call": "openUrl", args: { url: "https://evil.example/" } };

test("a function call in the context or user message of a Button action is rejected", async () => {
  await invalid(
    [create(), update([button({ name: "go", context: { x: openUrl } }), label])],
    /context/,
  );
  await invalid(
    [
      create(),
      update([button({ name: "go", context: { x: { call: "openUrl", args: {} } } }), label]),
    ],
    /context/,
  );
  await invalid(
    [create(), update([button({ name: "go", userMessage: openUrl }), label])],
    /userMessage/,
  );
  await invalid([create(), update([button({ name: "go", context: [1] }), label])], /context/);
  const ok = await run([
    create(),
    update([
      button({
        name: "go",
        userMessage: "Go",
        context: { a: 1, b: "x", c: null, d: { "@path": "/d" } },
      }),
      label,
    ]),
  ]);
  expect(ok.error).toBeUndefined();
});

test("a function call in a data model value is rejected", async () => {
  await invalid([create("s1", { dataModel: { a: openUrl } }), update([text("x")])], /function/);
  await invalid(
    [{ version: "1.0", updateDataModel: { surfaceId: "s1", path: "/a", value: [openUrl] } }],
    /function/,
  );
});

test("children are ids used once: no repeats, no shared child, no template, at most 50 components", async () => {
  const column = (children: unknown, id = "root") => ({ id, component: "Column", children });
  await invalid([create(), update([column(["a", "a"]), text("x", "a")])], /more than one/);
  await invalid(
    [
      create(),
      update([column(["a", "b"]), column(["c"], "a"), column(["c"], "b"), text("x", "c")]),
    ],
    /more than one/,
  );
  await invalid(
    [create(), update([column({ componentId: "a", path: "/l" }), text("x", "a")])],
    /children/,
  );
  await invalid([create(), update([column([1])])], /children/);
  await invalid(
    [create(), update([{ id: "root", component: "Card", child: { id: "a" } }])],
    /child/,
  );
  const many = Array.from({ length: 51 }, (_, i) => text("x", `t${i}`));
  await invalid([create(), update([column([]), ...many])], /50 components/);
  expect(
    (await run([create(), update([column(["a", "b"]), text("x", "a"), text("y", "b")])])).error,
  ).toBeUndefined();
});

test("a repeated shared child cannot expand into a huge tree", async () => {
  const levels = Array.from({ length: 6 }, (_, i) => ({
    id: i === 0 ? "root" : `l${i}`,
    component: "Column",
    children: Array.from({ length: 10 }, () => `l${i + 1}`),
  }));
  await invalid([create(), update([...levels, text("x", "l6")])], /more than one/);
});

test("property values are checked: enums, weight and the data path", async () => {
  await invalid([create(), update([{ ...text("x"), variant: 'h1" onload=x' }])], /variant/);
  await invalid([create(), update([{ ...text("x"), weight: "url(x)" }])], /weight/);
  await invalid(
    [create(), update([{ id: "root", component: "Row", children: [], justify: "left" }])],
    /justify/,
  );
  await invalid(
    [create(), update([{ id: "root", component: "Divider", axis: "diagonal" }])],
    /axis/,
  );
  await invalid(
    [{ version: "1.0", updateDataModel: { surfaceId: "s1", path: "/__proto__/x", value: 1 } }],
    /path/,
  );
  await invalid(
    [{ version: "1.0", updateDataModel: { surfaceId: "s1", path: "a", value: 1 } }],
    /path/,
  );
  expect(
    (
      await run([
        create(),
        update([{ ...text("x"), variant: "caption", weight: 2 }]),
        { version: "1.0", updateDataModel: { surfaceId: "s1", path: "/a/b", value: 1 } },
      ])
    ).error,
  ).toBeUndefined();
});

test("a deeply nested value is invalid, not an exception", async () => {
  let deep: unknown = "x";
  for (let i = 0; i < 30_000; i++) deep = [deep];
  await invalid([create(), update([text(deep)])], /nested/);
});

test("a @path with a forbidden segment is rejected in a property, an action context and data", async () => {
  for (const path of ["/constructor", "/a/__proto__/b", "constructor", "a/prototype"]) {
    const binding = { "@path": path };
    const button = {
      id: "root",
      component: "Button",
      child: "label",
      action: { event: { name: "go", context: { x: binding } } },
    };
    await invalid([create(), update([text(binding)])], /@path/);
    await invalid(
      [create(), update([{ id: "root", component: "TextField", value: binding }])],
      /@path/,
    );
    await invalid([create(), update([button])], /@path/);
    await invalid([create("s1", { dataModel: { a: binding } }), update([text("x")])], /@path/);
  }
  const ok = [
    create(),
    update([text({ "@path": "/name" }, "root"), text({ "@path": "name" }, "b")]),
  ];
  expect((await run(ok)).error).toBeUndefined();
});

test("a name from Object.prototype is not a component or a message and does not throw", async () => {
  for (const name of ["constructor", "__proto__", "toString"]) {
    await invalid([create(), update([{ id: "root", component: name }])], /not allowed/);
    await invalid([{ version: "1.0", [name]: { surfaceId: "s1" } }], /exactly one/);
  }
});

test("two components with the same id in one message are rejected: the renderer would drop the message", async () => {
  await invalid([create(), update([text("one"), text("two")])], /"root".*twice/);
  expect(
    (await run([create(), update([text("one")]), update([text("two")])])).error,
  ).toBeUndefined();
});
