import { expect, test } from "bun:test";

import {
  RENDER_UI_CATALOG_ID,
  RENDER_UI_COMPONENTS,
  validateRenderUi,
} from "../../../../../packages/tools/src/render-ui";
import { SURFACE_COMPONENTS, createSurfaceFeed } from "../assistant/assistant-a2ui";
import { a2uiComponents, compositions, toMessages } from "./a2ui-components";

test("the page documents every component the chat renderer has, in its order", () => {
  expect(a2uiComponents.map((doc) => doc.name)).toEqual([...SURFACE_COMPONENTS]);
  expect(a2uiComponents.map((doc) => doc.name)).toEqual([...RENDER_UI_COMPONENTS]);
});

test("every example is accepted by the renderer the chat uses, and draws one surface with a root", () => {
  const examples = [...a2uiComponents.flatMap((doc) => doc.examples), ...compositions];
  expect(examples.length).toBeGreaterThan(a2uiComponents.length);
  for (const example of examples) {
    const messages = toMessages(example);
    const feed = createSurfaceFeed();
    expect(feed.processor.processMessagesWithErrors(messages), example.title).toEqual([]);
    const surfaces = [...feed.processor.getSurfaces().values()];
    expect(surfaces, example.title).toHaveLength(1);
    expect(surfaces[0]?.componentsModel.has("root"), example.title).toBe(true);
  }
});

test("each component's examples use that component", () => {
  for (const doc of a2uiComponents)
    for (const example of doc.examples)
      expect(
        example.components.some((component) => component.component === doc.name),
        `${doc.name}: ${example.title}`,
      ).toBe(true);
});

test("the examples ask for the catalog the tool forces", () => {
  const [open] = toMessages(a2uiComponents[0]!.examples[0]!) as {
    createSurface: { catalogId: string };
  }[];
  expect(open?.createSurface.catalogId).toBe(RENDER_UI_CATALOG_ID);
});

test("every example is also one the render_ui tool lets through, so an agent can send it", () => {
  const examples = [...a2uiComponents.flatMap((doc) => doc.examples), ...compositions];
  for (const example of examples)
    expect(validateRenderUi(toMessages(example)), example.title).not.toHaveProperty("error");
});
