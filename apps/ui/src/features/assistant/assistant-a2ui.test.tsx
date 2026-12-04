import { expect, test } from "bun:test";

import { basicCatalog } from "@a2ui/web_core/v1_0";
import { renderToStaticMarkup } from "react-dom/server";

import {
  RENDER_UI_CATALOG_ID,
  RENDER_UI_COMPONENTS,
  RENDER_UI_EXAMPLE,
  RENDER_UI_TOOL,
} from "../../../../../packages/tools/src/render-ui";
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
