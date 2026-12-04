import { expect, test } from "bun:test";

import {
  RENDER_UI_CATALOG_ID,
  RENDER_UI_COMPONENTS,
  RENDER_UI_EXAMPLE,
  RENDER_UI_INSTRUCTION,
  RENDER_UI_TOOL,
  MAX_RENDER_UI_FAILURES,
  createRenderUiTool,
  limitRenderUiRetries,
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

test("names the tool and lists the components it allows", () => {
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
    "Icon",
    "List",
    "Tabs",
    "Modal",
    "CheckBox",
    "ChoicePicker",
    "Slider",
    "DateTimeInput",
    "Table",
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

test("only the allowed components and their own properties are accepted", async () => {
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

test("accepts the messages as JSON text, which some models send for an array", async () => {
  const messages = [create(), update([text("Hi")])];
  const fromText = await run(JSON.stringify(messages));
  expect(fromText).toEqual(await run(messages));
  expect(fromText.messages).toHaveLength(2);
});

test("a string that is not a JSON array is still rejected", async () => {
  await expect(run("not json")).rejects.toThrow("messages");
  await expect(run('{"version":"1.0"}')).rejects.toThrow("messages");
});

test("text that is not valid JSON is reported as such, so the model can correct it", async () => {
  // A model that writes the array as text can drop a closing bracket; the error must say the text is
  // not JSON, instead of the type error the model would repeat unchanged.
  const broken = JSON.stringify([create(), update([text("Hi")])]).slice(0, -1);
  await expect(run(broken)).rejects.toThrow(/messages.*not valid JSON/s);
  await expect(run(broken)).rejects.toThrow(/send the messages as an array, not as text/);
});

test("the declaration still tells the model that messages is an array", () => {
  // oxlint-disable-next-line no-underscore-dangle -- the only way to read the declaration ADK sends
  const declaration = createRenderUiTool()._getDeclaration();
  expect(String(declaration.parameters?.properties?.messages?.type)).toBe("ARRAY");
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

const ok = async (...components: unknown[]) => {
  const result = await run([create(), update(components)]);
  expect(result.error, JSON.stringify(result)).toBeUndefined();
};
const bad = (components: unknown[], detail: RegExp) =>
  invalid([create(), update(components)], detail);
const at = (path: string) => ({ "@path": path });

test("Icon takes one of the built-in names and nothing else: no path, no binding", async () => {
  await ok({ id: "root", component: "Icon", name: "calendarToday" });
  await bad([{ id: "root", component: "Icon", name: "calendar_today" }], /name/);
  await bad([{ id: "root", component: "Icon", name: { svgPath: "M0 0h24v24H0z" } }], /name/);
  await bad([{ id: "root", component: "Icon", name: at("/icon") }], /name/);
  await bad([{ id: "root", component: "Icon" }], /name/);
});

test("List and Modal reference their children by id, each used once", async () => {
  await ok(
    {
      id: "root",
      component: "List",
      children: ["a", "b"],
      direction: "horizontal",
      align: "center",
    },
    text("x", "a"),
    text("y", "b"),
  );
  await bad(
    [{ id: "root", component: "List", children: ["a"], direction: "diagonal" }],
    /direction/,
  );
  await bad([{ id: "root", component: "List" }], /children/);
  await ok(
    { id: "root", component: "Modal", trigger: "open", content: "body" },
    { id: "open", component: "Button", child: "label", action: { event: { name: "x" } } },
    text("Open", "label"),
    text("Inside", "body"),
  );
  await bad([{ id: "root", component: "Modal", trigger: "open" }], /content/);
  await bad([{ id: "root", component: "Modal", trigger: "a", content: { id: "b" } }], /content/);
  await bad(
    [
      { id: "root", component: "Column", children: ["m", "t"] },
      { id: "m", component: "Modal", trigger: "t", content: "b" },
      text("x", "t"),
      text("y", "b"),
    ],
    /more than one/,
  );
});

test("Tabs are a short list of { title, child }, each child used once", async () => {
  const tabs = [
    { title: "One", child: "a" },
    { title: at("/second"), child: "b" },
  ];
  await ok({ id: "root", component: "Tabs", tabs }, text("x", "a"), text("y", "b"));
  await bad([{ id: "root", component: "Tabs", tabs: [] }], /tabs/);
  await bad([{ id: "root", component: "Tabs" }], /tabs/);
  await bad(
    [{ id: "root", component: "Tabs", tabs: [{ title: "x", child: "a", extra: 1 }] }],
    /tabs/,
  );
  await bad([{ id: "root", component: "Tabs", tabs: [{ title: 1, child: "a" }] }], /tabs/);
  await bad(
    [{ id: "root", component: "Tabs", tabs: [{ title: "x", child: { id: "a" } }] }],
    /tabs/,
  );
  const many = Array.from({ length: 11 }, (_, i) => ({ title: `t${i}`, child: `c${i}` }));
  await bad([{ id: "root", component: "Tabs", tabs: many }], /tabs/);
  await bad(
    [
      {
        id: "root",
        component: "Tabs",
        tabs: [
          { title: "x", child: "a" },
          { title: "y", child: "a" },
        ],
      },
      text("x", "a"),
    ],
    /more than one/,
  );
});

test("CheckBox and Slider take a literal or a data binding, and a function is rejected", async () => {
  await ok({ id: "root", component: "CheckBox", label: "Agree", value: at("/agree") });
  await ok({ id: "root", component: "CheckBox", label: "Agree", value: true });
  await bad([{ id: "root", component: "CheckBox", label: "Agree", value: "yes" }], /value/);
  await bad([{ id: "root", component: "CheckBox", value: true }], /label/);
  await ok({
    id: "root",
    component: "Slider",
    label: "Volume",
    value: at("/v"),
    min: 0,
    max: 10,
    steps: 5,
  });
  await bad([{ id: "root", component: "Slider", value: 1 }], /max/);
  await bad([{ id: "root", component: "Slider", value: "1", max: 10 }], /value/);
  await bad([{ id: "root", component: "Slider", value: 1, max: 10, steps: 0 }], /steps/);
  await bad([{ id: "root", component: "Slider", value: 1, max: 10, steps: 1.5 }], /steps/);
  await bad([{ id: "root", component: "Slider", value: 1, max: "10" }], /max/);
  await bad(
    [
      {
        id: "root",
        component: "CheckBox",
        label: "x",
        value: { "@call": "not", args: { value: true } },
      },
    ],
    /function/,
  );
});

test("ChoicePicker takes options of { label, value } and a value list or binding", async () => {
  const options = [
    { label: "Red", value: "r" },
    { label: "Blue", value: "b" },
  ];
  await ok({
    id: "root",
    component: "ChoicePicker",
    label: "Colour",
    options,
    value: at("/colour"),
    variant: "multipleSelection",
    displayStyle: "chips",
    filterable: true,
  });
  await ok({ id: "root", component: "ChoicePicker", options, value: ["r"] });
  await bad([{ id: "root", component: "ChoicePicker", value: ["r"] }], /options/);
  await bad([{ id: "root", component: "ChoicePicker", options }], /value/);
  await bad([{ id: "root", component: "ChoicePicker", options, value: "r" }], /value/);
  await bad([{ id: "root", component: "ChoicePicker", options, value: [1] }], /value/);
  await bad(
    [{ id: "root", component: "ChoicePicker", options: [{ label: "Red" }], value: [] }],
    /options/,
  );
  await bad(
    [
      {
        id: "root",
        component: "ChoicePicker",
        options: [{ label: "R", value: "r", x: 1 }],
        value: [],
      },
    ],
    /options/,
  );
  await bad(
    [{ id: "root", component: "ChoicePicker", options, value: [], variant: "many" }],
    /variant/,
  );
  await bad(
    [{ id: "root", component: "ChoicePicker", options, value: [], displayStyle: "grid" }],
    /displayStyle/,
  );
  await bad(
    [{ id: "root", component: "ChoicePicker", options, value: [], filterable: "yes" }],
    /filterable/,
  );
  const many = Array.from({ length: 51 }, (_, i) => ({ label: `o${i}`, value: `${i}` }));
  await bad([{ id: "root", component: "ChoicePicker", options: many, value: [] }], /options/);
});

test("DateTimeInput takes an ISO string or binding and booleans for what it asks", async () => {
  await ok({
    id: "root",
    component: "DateTimeInput",
    label: "When",
    value: at("/when"),
    enableDate: true,
    enableTime: true,
    min: "2025-01-01",
    max: "2025-12-31",
  });
  await ok({ id: "root", component: "DateTimeInput", value: "" });
  await bad([{ id: "root", component: "DateTimeInput" }], /value/);
  await bad([{ id: "root", component: "DateTimeInput", value: 5 }], /value/);
  await bad(
    [{ id: "root", component: "DateTimeInput", value: "", enableDate: "yes" }],
    /enableDate/,
  );
  await bad([{ id: "root", component: "DateTimeInput", value: "", min: 3 }], /min/);
});

test("the text of the new components is plain too: no Markdown link or HTML", async () => {
  await bad(
    [{ id: "root", component: "CheckBox", label: "[x](https://e.example)", value: true }],
    /plain/,
  );
  await bad(
    [{ id: "root", component: "ChoicePicker", options: [{ label: "<b>", value: "a" }], value: [] }],
    /plain/,
  );
  await bad(
    [{ id: "root", component: "Tabs", tabs: [{ title: "![i](u)", child: "a" }] }, text("x", "a")],
    /plain/,
  );
});

const columns = [
  { key: "name", title: "Name", sortable: true },
  { key: "qty", title: "Qty" },
];

test("Table takes columns of { key, title, sortable? } and rows of plain cells, or a binding to them", async () => {
  await ok({
    id: "root",
    component: "Table",
    columns,
    rows: [
      { name: "Tea", qty: 2 },
      { name: "Milk", qty: null },
    ],
  });
  await ok({ id: "root", component: "Table", label: "Order", columns, rows: at("/rows") });
  await ok({ id: "root", component: "Table", columns: [{ key: "a", title: at("/t") }], rows: [] });
  await bad([{ id: "root", component: "Table", rows: [] }], /needs columns/);
  await bad([{ id: "root", component: "Table", columns }], /needs rows/);
  await bad([{ id: "root", component: "Table", columns: [], rows: [] }], /columns/);
  await bad([{ id: "root", component: "Table", columns: [{ key: "a" }], rows: [] }], /columns/);
  await bad(
    [{ id: "root", component: "Table", columns: [{ key: "a b", title: "A" }], rows: [] }],
    /columns/,
  );
  await bad(
    [{ id: "root", component: "Table", columns: [{ key: "__proto__", title: "A" }], rows: [] }],
    /columns/,
  );
  await bad(
    [
      {
        id: "root",
        component: "Table",
        columns: [{ key: "a", title: "A", sortable: "yes" }],
        rows: [],
      },
    ],
    /columns/,
  );
  await bad(
    [{ id: "root", component: "Table", columns: [{ key: "a", title: "A", width: 3 }], rows: [] }],
    /columns/,
  );
  await bad([{ id: "root", component: "Table", columns, rows: [["Tea", 2]] }], /rows/);
  await bad([{ id: "root", component: "Table", columns, rows: [{ name: { a: 1 } }] }], /rows/);
  await bad([{ id: "root", component: "Table", columns, rows: [{ name: [1] }] }], /rows/);
  await bad([{ id: "root", component: "Table", columns, rows: "x" }], /rows/);
  await bad([{ id: "root", component: "Table", columns, rows: [], children: ["a"] }], /children/);
});

test("Table has at most 12 columns and 100 rows, and its cells are plain text", async () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `c${i}`, title: "T" }));
  await ok({ id: "root", component: "Table", columns: many(12), rows: [] });
  await bad([{ id: "root", component: "Table", columns: many(13), rows: [] }], /columns/);
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `r${i}` }));
  await ok({ id: "root", component: "Table", columns, rows: rows(100) });
  await bad([{ id: "root", component: "Table", columns, rows: rows(101) }], /rows/);
  await bad(
    [{ id: "root", component: "Table", columns, rows: [{ name: "[x](https://e.example)" }] }],
    /plain/,
  );
  await bad(
    [{ id: "root", component: "Table", columns: [{ key: "a", title: "<b>" }], rows: [] }],
    /plain/,
  );
  await bad(
    [{ id: "root", component: "Table", columns, rows: [{ name: { "@call": "openUrl" } }] }],
    /function/,
  );
});

test("the instruction names every component it allows", () => {
  for (const name of RENDER_UI_COMPONENTS) expect(RENDER_UI_INSTRUCTION).toContain(name);
  expect(RENDER_UI_INSTRUCTION).toContain("@path");
});

test("the instruction tells the model not to repeat a surface's data in its text", () => {
  expect(RENDER_UI_INSTRUCTION).toMatch(/do not repeat[^.]*Markdown table/i);
});

test("the instruction has a Table stand alone, and a Card only around a larger composition", () => {
  expect(RENDER_UI_INSTRUCTION).toMatch(
    /Table[^.]*alone[^.]*Card only when[^.]*larger composition/i,
  );
});

// A model that cannot write valid messages called render_ui 37 times until the run's time budget
// ended it, with no answer. After MAX_RENDER_UI_FAILURES failures in one invocation the tool is
// no longer offered, so the model answers in text.
const toolResponse = (
  response: Record<string, unknown>,
  invocationId = "i1",
  name = RENDER_UI_TOOL,
) => ({
  invocationId,
  content: { role: "user", parts: [{ functionResponse: { name, response } }] },
});
const failed = (invocationId = "i1") => toolResponse({ error: "invalid_a2ui" }, invocationId);

const offered = (events: unknown[]) => {
  const request = {
    contents: [],
    config: {
      tools: [{ functionDeclarations: [{ name: RENDER_UI_TOOL }, { name: "other_tool" }] }],
      systemInstruction: "Be brief.",
    },
  };
  const result = limitRenderUiRetries({
    context: { invocationId: "i1", invocationContext: { session: { events } } } as never,
    request: request as never,
  });
  expect(result).toBeUndefined();
  const names = request.config.tools.flatMap((tool) =>
    tool.functionDeclarations.map((declaration) => declaration.name),
  );
  return { names, systemInstruction: request.config.systemInstruction };
};

test("render_ui stays offered below the failure limit", () => {
  const events = Array.from({ length: MAX_RENDER_UI_FAILURES - 1 }, () => failed());
  const { names, systemInstruction } = offered(events);
  expect(names).toEqual([RENDER_UI_TOOL, "other_tool"]);
  expect(systemInstruction).toBe("Be brief.");
});

test("render_ui is withdrawn after the failure limit, and the model is told to answer in text", () => {
  const events = Array.from({ length: MAX_RENDER_UI_FAILURES }, () => failed());
  const { names, systemInstruction } = offered(events);
  expect(names).toEqual(["other_tool"]);
  expect(systemInstruction).toContain("Be brief.");
  expect(systemInstruction).toMatch(/render_ui .*unavailable.*answer in text/i);
});

test("failures count across successes, so a model that alternates is still stopped", () => {
  const ok = toolResponse({ messages: [] });
  const events = [failed(), ok, failed(), ok, failed()];
  expect(offered(events).names).toEqual(["other_tool"]);
});

test("only render_ui failures of this invocation count", () => {
  const events = [
    failed("i0"),
    failed("i0"),
    failed("i0"),
    toolResponse({ error: "x" }, "i1", "other_tool"),
    toolResponse({ error: "x" }, "i1", "other_tool"),
    toolResponse({ messages: [] }),
    failed(),
  ];
  expect(offered(events).names).toEqual([RENDER_UI_TOOL, "other_tool"]);
});
