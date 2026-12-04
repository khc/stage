import { expect, test } from "bun:test";

import {
  NodeResolver,
  basicCatalog,
  getValue,
  isWebComponentImplementation,
} from "@a2ui/web_core/v1_0";
import { renderToStaticMarkup } from "react-dom/server";

import {
  RENDER_UI_CATALOG_ID,
  RENDER_UI_COMPONENTS,
  RENDER_UI_EXAMPLE,
  RENDER_UI_ICONS,
  RENDER_UI_TOOL,
} from "../../../../../packages/tools/src/render-ui";
import {
  firstText,
  part,
  shadcnComponents,
  splitColumn,
  toDate,
  weightStyle,
  withDate,
  withTime,
} from "./a2ui-shadcn";
import {
  SurfaceTable,
  toColumns,
  toRows,
  type TableInitialState,
  type TableProps,
} from "./a2ui-table";
import {
  SURFACE_COMPONENTS,
  surfaceCatalog,
  createSurfaceFeed,
  createdSurfaceIds,
  onSurfaceAction,
  ownSurfaceIds,
} from "./assistant-a2ui";
import { A2uiBoundary } from "./assistant-a2ui-lazy";
import { RENDER_UI_TOOL as chatRenderUiTool } from "./assistant-model";

const messages = RENDER_UI_EXAMPLE as unknown[];
const surfaceIds = (feed: ReturnType<typeof createSurfaceFeed>) => [
  ...feed.processor.getSurfaces().keys(),
];

test("the catalog the tool forces is the one the renderer has", () => {
  expect((basicCatalog as { id: string }).id).toBe(RENDER_UI_CATALOG_ID);
});

test("the renderer accepts the example the tool teaches the model", () => {
  const feed = createSurfaceFeed();
  expect(feed.processor.processMessagesWithErrors(messages)).toEqual([]);
  expect(surfaceIds(feed)).toEqual(["form"]);
});

test("a list that grows is applied from where it stopped, without resetting the surface", () => {
  const feed = createSurfaceFeed();
  expect(feed.feed(messages.slice(0, 1))).toBe(true);
  expect(feed.feed(messages)).toBe(true);
  const surface = feed.processor.getSurface("form");
  const rename = {
    version: "1.0",
    updateComponents: {
      surfaceId: "form",
      components: [{ id: "title", component: "Text", text: "Changed" }],
    },
  };
  expect(feed.feed([...messages, rename])).toBe(true);
  expect(feed.processor.getSurface("form")).toBe(surface);
});

test("a shorter list or another first message is another thread", () => {
  const feed = createSurfaceFeed();
  feed.feed(messages);
  expect(feed.feed(messages.slice(0, 1))).toBe(false);
  expect(feed.feed([{ ...(messages[0] as object) }, messages[1]])).toBe(false);
});

test("a message the renderer rejects is dropped and the surfaces stay", () => {
  const feed = createSurfaceFeed();
  const bad = {
    version: "1.0",
    updateComponents: {
      surfaceId: "form",
      components: [{ id: "x-y", component: "Text", text: "" }],
    },
  };
  expect(feed.feed([...messages, bad])).toBe(true);
  expect(surfaceIds(feed)).toEqual(["form"]);
});

test("a turn owns the surfaces it creates", () => {
  expect(createdSurfaceIds(messages)).toEqual(["form"]);
  expect(createdSurfaceIds([messages[1], null, "x"])).toEqual([]);
});

test("the chat hides the tool the agent has", () => {
  expect(chatRenderUiTool).toBe(RENDER_UI_TOOL);
});

test("a click on a surface reaches the handler as an action, until it is stopped", async () => {
  const feed = createSurfaceFeed();
  feed.feed(messages);
  const actions: { name: string; surfaceId: string; sourceComponentId: string }[] = [];
  const stop = onSurfaceAction(feed.processor, (action) => actions.push(action));
  const surface = feed.processor.getSurface("form")!;
  await surface.dispatchAction({ event: { name: "submit_name", context: {} } }, "send");
  expect(actions).toMatchObject([
    { name: "submit_name", surfaceId: "form", sourceComponentId: "send" },
  ]);
  stop();
  await surface.dispatchAction({ event: { name: "submit_name", context: {} } }, "send");
  expect(actions).toHaveLength(1);
});

test("the renderer has the components the tool allows, and no others or functions", () => {
  expect(SURFACE_COMPONENTS).toEqual([...RENDER_UI_COMPONENTS]);
  expect([...surfaceCatalog.components.keys()]).toEqual([...RENDER_UI_COMPONENTS]);
  expect([...surfaceCatalog.functions.keys()]).toEqual([]);
  expect(surfaceCatalog.id).toBe(RENDER_UI_CATALOG_ID);
});

test("a surface created again later belongs to the turn that created it first", () => {
  const again = [{ ...(messages[0] as object) }];
  const thread = [...messages, ...again];
  expect(ownSurfaceIds(thread, messages)).toEqual(["form"]);
  expect(ownSurfaceIds(thread, again)).toEqual([]);
  expect(ownSurfaceIds(thread, [])).toEqual([]);
});

const column = (id: string, children: string[]) => ({ id, component: "Column", children });
const text = (id: string) => ({ id, component: "Text", text: id });
const components = (list: unknown[]) => ({
  version: "1.0",
  updateComponents: { surfaceId: "s", components: list },
});
const open = {
  version: "1.0",
  createSurface: { surfaceId: "s", catalogId: basicCatalog.id },
};
const has = (feed: ReturnType<typeof createSurfaceFeed>, id: string) =>
  feed.processor.getSurface("s")?.componentsModel.has(id);

test("two calls that each fit cannot make a child shared, so the second is dropped", () => {
  const feed = createSurfaceFeed();
  const first = components([column("root", ["a", "b"]), column("a", ["c"]), text("b"), text("c")]);
  const shared = components([column("b", ["c"])]);
  feed.feed([open, first, shared]);
  expect(has(feed, "a")).toBe(true);
  expect(feed.processor.getSurface("s")?.componentsModel.get("b")?.type).toBe("Text");
});

test("a surface keeps at most 50 components over all calls; an update of an id is not a new one", () => {
  const feed = createSurfaceFeed();
  const many = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) => text(`t${from + i}`));
  const first = components([column("root", []), ...many(0, 30)]);
  const more = components(many(30, 60));
  const again = components(many(0, 5));
  feed.feed([open, first, more, again]);
  expect(has(feed, "t29")).toBe(true);
  expect(has(feed, "t30")).toBe(false);
});

test("a surface that throws while it renders shows a message instead of breaking the chat", () => {
  const boundary = new A2uiBoundary({ children: null });
  boundary.state = A2uiBoundary.getDerivedStateFromError();
  expect(renderToStaticMarkup(boundary.render())).toContain("This interface could not be shown.");
});

test("a surface deleted and created again counts only its new components", () => {
  const feed = createSurfaceFeed();
  const many = (prefix: string) => Array.from({ length: 40 }, (_, i) => text(`${prefix}${i}`));
  const remove = { version: "1.0", deleteSurface: { surfaceId: "s" } };
  feed.feed([
    open,
    components([column("root", []), ...many("a")]),
    remove,
    open,
    components([column("root", []), ...many("b")]),
  ]);
  expect(has(feed, "b39")).toBe(true);
});

test("every icon name the tool allows is one the renderer accepts", () => {
  const feed = createSurfaceFeed();
  const messages = RENDER_UI_ICONS.flatMap((name, i) => [
    { version: "1.0", createSurface: { surfaceId: `s${i}`, catalogId: basicCatalog.id } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: `s${i}`,
        components: [{ id: "root", component: "Icon", name }],
      },
    },
  ]);
  expect(feed.processor.processMessagesWithErrors(messages)).toEqual([]);
  expect(surfaceIds(feed)).toHaveLength(RENDER_UI_ICONS.length);
});

test("a Tab or Modal child that another component already holds is a shared child, so it is dropped", () => {
  const feed = createSurfaceFeed();
  const tabs = {
    id: "root",
    component: "Tabs",
    tabs: [
      { title: "a", child: "a" },
      { title: "b", child: "b" },
    ],
  };
  const first = components([tabs, text("a"), text("b")]);
  const shared = components([{ id: "m", component: "Modal", trigger: "b", content: "a" }]);
  feed.feed([open, first, shared]);
  expect(has(feed, "m")).toBe(false);
  expect(has(feed, "root")).toBe(true);
});

// The parts the app draws with shadcn (a2ui-shadcn.tsx) replace the catalog's Lit elements of the same names.
test("seven components are drawn by shadcn parts, the Table is the app's own, and the rest stay the catalog's Lit elements", () => {
  const shadcn = new Set([
    "Card",
    "CheckBox",
    "Slider",
    "ChoicePicker",
    "DateTimeInput",
    "Tabs",
    "Modal",
    "Table",
  ]);
  for (const [name, component] of surfaceCatalog.components)
    expect(isWebComponentImplementation(component as never)).toBe(!shadcn.has(name));
});

test("a shadcn part keeps the catalog's own schema, so the tool and the processor validate as before", () => {
  for (const { name, schema } of shadcnComponents)
    expect(schema === basicCatalog.components.get(name)?.schema).toBe(true);
});

// A card's trailing Buttons, or Rows of Buttons, are its footer.
const splitOf = (list: unknown[]) => {
  const feed = createSurfaceFeed();
  feed.feed([open, components([{ id: "root", component: "Card", child: "col" }, ...list])]);
  const surface = feed.processor.getSurface("s");
  const resolver = new NodeResolver(
    surface as never,
    (surface as never as { defaultCatalog: never }).defaultCatalog,
  );
  const card = getValue(resolver.rootNode) as unknown as { props: never };
  const { child } = getValue(card.props) as { child: never };
  const split = splitColumn(child);
  resolver.dispose();
  return (
    split && {
      body: split.body.map((n) => n.componentId),
      footer: split.footer.map((n) => n.componentId),
    }
  );
};
const button = (id: string) => [
  { id, component: "Button", child: `${id}_t`, action: { event: { name: id } } },
  { id: `${id}_t`, component: "Text", text: id },
];

test("a card ends in a footer of the Buttons, or Row of Buttons, that close its Column", () => {
  expect(splitOf([column("col", ["a", "b", "go"]), text("a"), text("b"), ...button("go")])).toEqual(
    { body: ["a", "b"], footer: ["go"] },
  );
  expect(
    splitOf([
      column("col", ["a", "row"]),
      text("a"),
      { id: "row", component: "Row", children: ["x", "y"] },
      ...button("x"),
      ...button("y"),
    ]),
  ).toEqual({ body: ["a"], footer: ["row"] });
});

test("a card with no actions, only actions, or a Row that holds more than Buttons has no footer", () => {
  expect(splitOf([column("col", ["a", "b"]), text("a"), text("b")])).toBeUndefined();
  expect(splitOf([column("col", ["x", "y"]), ...button("x"), ...button("y")])).toBeUndefined();
  expect(
    splitOf([
      column("col", ["a", "row"]),
      text("a"),
      { id: "row", component: "Row", children: ["t", "x"] },
      text("t"),
      ...button("x"),
    ]),
  ).toBeUndefined();
});

test("a weight is the flex share of the parts drawn by shadcn, as it is for the Lit ones", () => {
  expect(weightStyle(2)).toEqual({ flex: "2" });
  expect(weightStyle(0.5)).toEqual({ flex: "0.5" });
  expect(weightStyle(undefined)).toBeUndefined();
  expect(weightStyle("2")).toBeUndefined();
});

test("a date and a time are read from, and put back into, the one value the component holds", () => {
  expect(part("2025-06-15T09:30:00", "date")).toBe("2025-06-15");
  expect(part("2025-06-15T09:30:00", "time")).toBe("09:30");
  expect(part("2025-06-15T09:30:00+02:00", "time")).toBe("09:30");
  expect(part("2025-06-15", "date")).toBe("2025-06-15");
  expect(part("2025-06-15", "time")).toBe("");
  expect(part("09:30", "time")).toBe("09:30");
  expect(part("09:30", "date")).toBe("");
  expect(part("", "date")).toBe("");
  expect(withDate("2025-06-15", "09:30", true)).toBe("2025-06-15T09:30:00");
  expect(withDate("2025-06-15", "", true)).toBe("2025-06-15T00:00:00");
  expect(withDate("2025-06-15", "09:30", false)).toBe("2025-06-15");
  expect(withTime("10:45", "2025-06-15", true)).toBe("2025-06-15T10:45:00");
  expect(withTime("10:45", "2025-06-15", false)).toBe("10:45");
  expect(withTime("10:45", "", true)).toMatch(/^\d{4}-\d{2}-\d{2}T10:45:00$/);
});

test("a date that does not exist is no date, not the next valid one", () => {
  expect(toDate("2025-06-15")?.getDate()).toBe(15);
  expect(toDate("2024-02-29")?.getMonth()).toBe(1);
  expect(toDate("2025-02-29")).toBeUndefined();
  expect(toDate("2025-13-45")).toBeUndefined();
  expect(toDate("")).toBeUndefined();
});

test("a dialog without a label is named by the first text of its content", () => {
  const feed = createSurfaceFeed();
  feed.feed([
    open,
    components([
      { id: "root", component: "Modal", trigger: "go", content: "col" },
      column("col", ["pic", "head", "body"]),
      { id: "pic", component: "Divider" },
      text("head"),
      text("body"),
      ...button("go"),
    ]),
  ]);
  const surface = feed.processor.getSurface("s");
  const resolver = new NodeResolver(
    surface as never,
    (surface as never as { defaultCatalog: never }).defaultCatalog,
  );
  const modal = getValue(resolver.rootNode) as unknown as { props: never };
  const { content } = getValue(modal.props) as { content: never };
  const title = firstText(content);
  resolver.dispose();
  expect(title).toBe("head");
});

const rowsOf = (...values: unknown[]) => values;

test("a table's rows are the objects of its list, and only a column marked sortable sorts", () => {
  expect(toRows(rowsOf({ a: 1 }, 5, "x", null, ["y"], { b: 2 }))).toEqual([{ a: 1 }, { b: 2 }]);
  expect(toRows(undefined)).toEqual([]);
  expect(toRows({ a: 1 })).toEqual([]);
  const columns = toColumns([
    { key: "a", title: "A", sortable: true },
    { key: "b", title: "B" },
  ]);
  expect(columns.map((c) => [c.id, c.enableSorting])).toEqual([
    ["a", true],
    ["b", false],
  ]);
});

const markup = (props: TableProps, initialState?: TableInitialState) =>
  renderToStaticMarkup(<SurfaceTable {...props} initialState={initialState} />);

test("a table draws its column names as the header and one body row for each object", () => {
  const html = markup({
    label: "Stock",
    columns: [
      { key: "name", title: "Name", sortable: true },
      { key: "qty", title: "Qty" },
    ],
    rows: [
      { name: "pear", qty: 10 },
      { name: "apple", qty: null, extra: "ignored" },
    ],
  });
  expect(html).toMatch(/<caption [^>]*sr-only[^>]*>Stock<\/caption>/);
  expect(html.match(/<th /g)).toHaveLength(2);
  // only the sortable column has a button in its header
  expect(html.match(/<th [^>]*>.*?<\/th>/g)?.map((th) => th.includes("<button"))).toEqual([
    true,
    false,
  ]);
  expect(html.indexOf("pear")).toBeLessThan(html.indexOf("apple"));
  expect(html).not.toContain("ignored");
  expect(html).not.toContain("No results.");
});

test("a table with no rows says so, and a missing list of columns draws no header cell", () => {
  expect(markup({ columns: [{ key: "a", title: "A" }], rows: [] })).toContain("No results.");
  expect(markup({ columns: [{ key: "a", title: "A" }], rows: "not a list" })).toContain(
    "No results.",
  );
  expect(markup({ rows: [] }).match(/<th /g)).toBeNull();
});

test("a table surface is accepted by the renderer, bound columns and rows included", () => {
  const feed = createSurfaceFeed();
  const errors = feed.processor.processMessagesWithErrors([
    {
      version: "1.0",
      createSurface: {
        surfaceId: "s",
        catalogId: surfaceCatalog.id,
        dataModel: { rows: [{ n: "x" }], title: "N" },
      },
    },
    components([
      {
        id: "root",
        component: "Table",
        label: "Things",
        columns: [{ key: "n", title: { "@path": "/title" }, sortable: true }],
        rows: { "@path": "/rows" },
      },
    ]),
  ] as never);
  expect(errors).toEqual([]);
  expect(feed.processor.getSurface("s")?.componentsModel.get("root")?.type).toBe("Table");
  // a column without a key is the catalog's to reject, not the part's
  expect(
    createSurfaceFeed().processor.processMessagesWithErrors([
      open,
      components([{ id: "root", component: "Table", columns: [{ title: "A" }], rows: [] }]),
    ] as never),
  ).not.toEqual([]);
});

const numbered = (n: number) => Array.from({ length: n }, (_, i) => ({ n: `row${i + 1}` }));
const bodyRows = (html: string) => html.match(/<tbody.*<\/tbody>/)?.[0].match(/<tr /g)?.length;

test("a table looks like the shadcn Data Table: a bordered frame, and a footer with the count and Previous, Next", () => {
  const html = markup({ columns: [{ key: "n", title: "N" }], rows: numbered(3) });
  expect(html).toContain("overflow-hidden rounded-md border");
  expect(html).toContain("3 row(s)");
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Previous<\/button>/);
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Next<\/button>/);
});

test("a table shows ten rows to a page and lets the Next button reach the rest", () => {
  const html = markup({ columns: [{ key: "n", title: "N" }], rows: numbered(25) });
  expect(bodyRows(html)).toBe(10);
  expect(html).toContain("25 row(s)");
  expect(html).toContain("row10");
  expect(html).not.toContain("row11");
  expect(html).toMatch(/<button(?![^>]*disabled="")[^>]*>Next<\/button>/);
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Previous<\/button>/);
});

// The first cell of each body row, in the order drawn.
const firstCells = (html: string) =>
  (
    html
      .match(/<tbody.*<\/tbody>/)?.[0]
      .split("<tr ")
      .slice(1) ?? []
  ).map((row) => row.match(/<td[^>]*>(.*?)<\/td>/)?.[1]?.replace(/<[^>]*>/g, ""));

const stock = {
  columns: [
    { key: "name", title: "Name", sortable: true },
    { key: "qty", title: "Qty", sortable: true },
    { key: "note", title: "Note" },
  ],
  rows: [
    { name: "plum", qty: null },
    { name: "lime" },
    { name: "kiwi", qty: "" },
    { name: "pear", qty: 10 },
    { name: "apple", qty: 9 },
    { name: "fig", qty: 100 },
  ],
};
const sortedBy = (id: string, desc: boolean) => markup(stock, { sorting: [{ id, desc }] });

test("a sorted column draws its rows in order, as text and as numbers, and says so in aria-sort", () => {
  expect(firstCells(markup(stock))).toEqual(["plum", "lime", "kiwi", "pear", "apple", "fig"]);
  expect(firstCells(sortedBy("name", false))).toEqual([
    "apple",
    "fig",
    "kiwi",
    "lime",
    "pear",
    "plum",
  ]);
  expect(firstCells(sortedBy("name", true))).toEqual([
    "plum",
    "pear",
    "lime",
    "kiwi",
    "fig",
    "apple",
  ]);
  // 9, 10, 100: numbers sort as numbers, not as text
  expect(firstCells(sortedBy("qty", false)).slice(0, 3)).toEqual(["apple", "pear", "fig"]);
  expect(firstCells(sortedBy("qty", true)).slice(0, 3)).toEqual(["fig", "pear", "apple"]);
  expect(sortedBy("name", false)).toContain('aria-sort="ascending"');
  expect(sortedBy("name", true)).toContain('aria-sort="descending"');
  expect(markup(stock)).not.toContain("aria-sort");
});

test("an empty or missing cell sorts last, whichever way the column sorts", () => {
  const empty = ["plum", "lime", "kiwi"];
  expect(firstCells(sortedBy("qty", false)).slice(3).toSorted()).toEqual(empty.toSorted());
  expect(firstCells(sortedBy("qty", true)).slice(3).toSorted()).toEqual(empty.toSorted());
});

test("a table on its last page shows the rest of the rows and only Previous is left to press", () => {
  const html = markup(
    { columns: [{ key: "n", title: "N" }], rows: numbered(25) },
    { pagination: { pageIndex: 2, pageSize: 10 } },
  );
  expect(firstCells(html)).toEqual(["row21", "row22", "row23", "row24", "row25"]);
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Next<\/button>/);
  expect(html).toMatch(/<button(?![^>]*disabled="")[^>]*>Previous<\/button>/);
});
