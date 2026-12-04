import { A2uiSurface } from "@a2ui/react";
import {
  MessageProcessor,
  basicCatalog,
  injectBasicCatalogStyles,
  type ActionPayload,
} from "@a2ui/web_core/v1_0";
import { useEffect, useState } from "react";

import { RunningContext, shadcnComponents } from "./a2ui-shadcn";
import { tableComponent } from "./a2ui-table";

type Surface = Parameters<typeof A2uiSurface>[0]["surface"];

// RENDER_UI_COMPONENTS of @stage/tools/render-ui. The renderer gets only these and no function, so what
// the tool's validation lets through cannot load media or open a URL. No Markdown renderer is set either
// (`setMarkdownRenderer`), so `Text` stays plain text: the tool checks text for Markdown by pattern only.
export const SURFACE_COMPONENTS = [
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
];
// The catalog's Lit parts, except the ones the app draws itself with shadcn (a2ui-shadcn.tsx), and the
// Table, which the Basic catalog does not have (a2ui-table.tsx).
const ownComponents = [...shadcnComponents, tableComponent];
export const surfaceCatalog = basicCatalog.derive({
  catalogId: basicCatalog.id,
  components: SURFACE_COMPONENTS.map(
    (name) => ownComponents.find((component) => component.name === name) ?? name,
  ),
  functions: [],
});

type Component = {
  id?: unknown;
  child?: unknown;
  children?: unknown;
  trigger?: unknown;
  content?: unknown;
  tabs?: unknown;
};
type Payload = { surfaceId?: unknown; components?: unknown };

const maxSurfaceComponents = 50;

// A surface holds at most 50 components and uses each id once as a child, over every message of the
// thread: calls that each pass the tool's check cannot together build a shared-child tree.
const fitsBudget = (components: Map<string, Component>) => {
  if (components.size > maxSurfaceComponents) return false;
  const refs = [...components.values()].flatMap(({ child, children, trigger, content, tabs }) =>
    [
      child,
      trigger,
      content,
      ...(Array.isArray(children) ? children : []),
      ...(Array.isArray(tabs) ? tabs.map((tab: { child?: unknown } | null) => tab?.child) : []),
    ].filter((ref) => ref !== undefined),
  );
  return new Set(refs).size === refs.length;
};

// The components a message leaves its surface with: the ones it held, the message's on top by id.
const componentsAfter = (held: Map<string, Map<string, Component>>, message: unknown) => {
  const kinds = message as { createSurface?: Payload; updateComponents?: Payload } | null;
  const payload = kinds?.createSurface ?? kinds?.updateComponents;
  if (typeof payload?.surfaceId !== "string" || !Array.isArray(payload.components)) return;
  const next = new Map(held.get(payload.surfaceId));
  for (const component of payload.components as Component[])
    next.set(String(component?.id), component);
  return { surfaceId: payload.surfaceId, next };
};

// Applies the A2UI messages of a thread to one processor. The thread's list only grows, so each call
// feeds the messages not seen yet; a shorter list or another first message is another thread.
export const createSurfaceFeed = () => {
  const processor = new MessageProcessor([surfaceCatalog as never]);
  const held = new Map<string, Map<string, Component>>();
  let seen = 0;
  let first: unknown;
  const feed = (messages: readonly unknown[]): boolean => {
    if (seen > messages.length || (seen > 0 && messages[0] !== first)) return false;
    first = messages[0];
    for (const message of messages.slice(seen)) {
      const after = componentsAfter(held, message);
      // A message the renderer rejects or the budget refuses is dropped: the surfaces stay as they are.
      if (after && !fitsBudget(after.next)) continue;
      const errors = processor.processMessagesWithErrors([message]);
      if (errors.length) continue;
      const deleted = (message as { deleteSurface?: { surfaceId?: unknown } } | null)
        ?.deleteSurface;
      if (after) held.set(after.surfaceId, after.next);
      else if (typeof deleted?.surfaceId === "string") held.delete(deleted.surfaceId);
    }
    seen = messages.length;
    return true;
  };
  return { processor, feed };
};

// Calls `handler` for every action a click on any of the processor's surfaces raises; returns the stop.
export const onSurfaceAction = (
  processor: MessageProcessor,
  handler: (action: ActionPayload) => void,
): (() => void) => {
  const subscription = processor.model.onAction.subscribe(handler);
  return () => subscription.unsubscribe();
};

// The ids of the surfaces a list of messages creates.
export const createdSurfaceIds = (messages: readonly unknown[]): string[] =>
  messages.flatMap((message) => {
    const created = (message as { createSurface?: { surfaceId?: unknown } } | null)?.createSurface;
    return typeof created?.surfaceId === "string" ? [created.surfaceId] : [];
  });

// The surfaces `own` creates that no earlier message of `messages` created: a second createSurface for an
// id is not a second surface, so only the turn that first created it shows it.
export const ownSurfaceIds = (messages: readonly unknown[], own: readonly unknown[]): string[] => {
  const start = own.length ? messages.indexOf(own[0]) : -1;
  const earlier = new Set(createdSurfaceIds(start > 0 ? messages.slice(0, start) : []));
  return createdSurfaceIds(own).filter((id) => !earlier.has(id));
};

// `messages` is every A2UI message of the thread, so a later turn can update a surface an earlier turn
// created; `own` is the messages of the turn that shows this component, which owns the surfaces it creates.
export default function A2uiSurfaces({
  messages,
  own,
  onAction,
  running,
}: {
  messages: readonly unknown[];
  own: readonly unknown[];
  onAction?: (action: ActionPayload) => void;
  // While a run is going a click is ignored, and the surface cannot be reached.
  running?: boolean;
}) {
  const [feed, setFeed] = useState(createSurfaceFeed);
  useEffect(() => injectBasicCatalogStyles(), []);
  // Another thread starts a new feed; the render is repeated with it at once.
  let current = feed;
  if (!current.feed(messages)) {
    current = createSurfaceFeed();
    current.feed(messages);
    setFeed(current);
  }
  const { processor } = current;
  useEffect(() => {
    if (!onAction) return;
    return onSurfaceAction(processor, onAction);
  }, [processor, onAction]);
  const ids = new Set(ownSurfaceIds(messages, own));
  const surfaces = [...current.processor.getSurfaces().values()].filter((surface) =>
    ids.has(surface.id),
  );
  return (
    <RunningContext.Provider value={running === true}>
      <div className="a2ui-themed mt-2 space-y-2">
        {surfaces.map((surface) => (
          <div key={surface.id} inert={running}>
            <A2uiSurface surface={surface as unknown as Surface} />
          </div>
        ))}
      </div>
    </RunningContext.Provider>
  );
}
