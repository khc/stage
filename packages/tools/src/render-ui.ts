import {
  FunctionTool,
  appendInstructions,
  getFunctionResponses,
  type LlmRequest,
  type SingleBeforeModelCallback,
} from "@google/adk";
import { z } from "zod";

// The A2UI 1.0 Basic catalog, limited to what a chat answer needs. The component names and their
// properties come from https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json.
export const RENDER_UI_TOOL = "render_ui";
export const RENDER_UI_CATALOG_ID =
  "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";
export const RENDER_UI_COMPONENTS = [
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
] as const;

// The Basic catalog's built-in icon names. The renderer turns each into a font ligature, so only these
// draw an icon; the catalog's `{ svgPath }` form, which draws any path, is not offered.
export const RENDER_UI_ICONS = [
  "accountCircle",
  "add",
  "arrowBack",
  "arrowForward",
  "attachFile",
  "calendarToday",
  "call",
  "camera",
  "check",
  "close",
  "delete",
  "download",
  "edit",
  "event",
  "error",
  "fastForward",
  "favorite",
  "favoriteOff",
  "folder",
  "help",
  "home",
  "info",
  "locationOn",
  "lock",
  "lockOpen",
  "mail",
  "menu",
  "moreVert",
  "moreHoriz",
  "notificationsOff",
  "notifications",
  "pause",
  "payment",
  "person",
  "phone",
  "photo",
  "play",
  "print",
  "refresh",
  "rewind",
  "search",
  "send",
  "settings",
  "share",
  "shoppingCart",
  "skipNext",
  "skipPrevious",
  "star",
  "starHalf",
  "starOff",
  "stop",
  "upload",
  "visibility",
  "visibilityOff",
  "volumeDown",
  "volumeMute",
  "volumeOff",
  "volumeUp",
  "warning",
] as const;

const maxMessages = 50;
const maxBytes = 64 * 1024;
const maxComponents = 50;
const maxDepth = 20;
const maxOptions = 50;
const maxTabs = 10;
const maxColumns = 12;
const maxRows = 100;
const common = ["id", "component", "weight"];
const properties: Record<string, string[]> = {
  Text: [...common, "text", "variant"],
  Column: [...common, "children", "justify", "align"],
  Row: [...common, "children", "justify", "align"],
  Card: [...common, "child"],
  Divider: [...common, "axis"],
  Button: [...common, "child", "variant", "action"],
  TextField: [...common, "label", "value", "placeholder", "variant"],
  Icon: [...common, "name"],
  List: [...common, "children", "direction", "align"],
  Tabs: [...common, "tabs"],
  Modal: [...common, "trigger", "content"],
  CheckBox: [...common, "label", "value"],
  ChoicePicker: [...common, "label", "options", "value", "variant", "displayStyle", "filterable"],
  Slider: [...common, "label", "value", "min", "max", "steps"],
  DateTimeInput: [...common, "label", "value", "enableDate", "enableTime", "min", "max"],
  Table: [...common, "label", "columns", "rows"],
};
const payloadKeys: Record<string, string[]> = {
  createSurface: ["surfaceId", "catalogId", "components", "dataModel"],
  updateComponents: ["surfaceId", "components"],
  updateDataModel: ["surfaceId", "path", "value"],
  deleteSurface: ["surfaceId"],
};
const eventKeys = ["name", "userMessage", "context"];
const justify = ["start", "center", "end", "spaceBetween", "spaceAround", "spaceEvenly", "stretch"];
const align = ["start", "center", "end", "stretch"];
// The values of the Basic catalog's enum properties.
const enums: Record<string, Record<string, string[]>> = {
  Text: { variant: ["caption", "body"] },
  Column: { justify, align },
  Row: { justify, align },
  Divider: { axis: ["horizontal", "vertical"] },
  Button: { variant: ["default", "primary", "borderless"] },
  TextField: { variant: ["longText", "number", "shortText", "obscured"] },
  List: { direction: ["vertical", "horizontal"], align },
  ChoicePicker: {
    variant: ["multipleSelection", "mutuallyExclusive"],
    displayStyle: ["checkbox", "chips"],
  },
};
const forbiddenSegments = new Set(["__proto__", "constructor", "prototype"]);
// The renderer rejects any other component id (UAX #31: XID_Start or _, then XID_Continue).
const identifier = /^[\p{XID_Start}_][\p{XID_Continue}]*$/u;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const unexpected = (value: Json, allowed: string[]) =>
  Object.keys(value).find((key) => !allowed.includes(key));

// A string the chat would render as Markdown or HTML must not be able to load or link anything.
const unsafeText = (value: unknown): boolean => {
  if (typeof value === "string") return /!\[|\]\(|</.test(value);
  if (Array.isArray(value)) return value.some(unsafeText);
  return isObject(value) && Object.values(value).some(unsafeText);
};

const hasFunction = (value: unknown): boolean => {
  if (Array.isArray(value)) return value.some(hasFunction);
  if (!isObject(value)) return false;
  return (
    "call" in value ||
    "@call" in value ||
    "functionCall" in value ||
    Object.values(value).some(hasFunction)
  );
};

const tooDeep = (value: unknown, depth = 0): boolean => {
  if (typeof value !== "object" || value === null) return false;
  if (depth >= maxDepth) return true;
  return Object.values(value).some((item) => tooDeep(item, depth + 1));
};

const isId = (value: unknown): value is string =>
  typeof value === "string" && identifier.test(value);

const isBinding = (value: unknown) =>
  isObject(value) && Object.keys(value).join() === "@path" && typeof value["@path"] === "string";

const isPlain = (value: unknown) =>
  value === null || ["string", "number", "boolean"].includes(typeof value);

const safeSegments = (path: string) =>
  !path.split("/").some((segment) => forbiddenSegments.has(segment));

const safePath = (path: unknown) =>
  typeof path === "string" && path.startsWith("/") && safeSegments(path);

// A binding the renderer would resolve through a forbidden segment makes it throw, in a property, a
// relative path or the data alike.
const hasUnsafeBinding = (value: unknown): boolean => {
  if (Array.isArray(value)) return value.some(hasUnsafeBinding);
  if (!isObject(value)) return false;
  const path = value["@path"];
  if ("@path" in value && !(typeof path === "string" && safeSegments(path))) return true;
  return Object.values(value).some(hasUnsafeBinding);
};

const unsafeBindingMessage =
  '"@path" must be a string without __proto__, constructor or prototype segments';

const checkAction = (action: unknown): string | undefined => {
  if (!isObject(action) || Object.keys(action).join() !== "event" || !isObject(action.event))
    return "Button action must be exactly { event: { name, userMessage?, context? } }; function calls are not allowed";
  const { event } = action;
  if (typeof event.name !== "string" || !event.name) return "Button action event needs a name";
  const extra = unexpected(event, eventKeys);
  if (extra) return `Button action event has an unexpected property "${extra}"`;
  if (event.userMessage !== undefined && typeof event.userMessage !== "string")
    return "Button action event userMessage must be a string";
  const { context } = event;
  if (
    context !== undefined &&
    !(isObject(context) && Object.values(context).every((v) => isPlain(v) || isBinding(v)))
  )
    return 'Button action event context must map names to plain values or { "@path": string } bindings';
  return undefined;
};

const checkValues = (name: string, component: Json): string | undefined => {
  const label = `${name} "${String(component.id)}"`;
  if (component.weight !== undefined && typeof component.weight !== "number")
    return `${label} weight must be a number`;
  for (const [key, allowed] of Object.entries(enums[name] ?? {})) {
    const value = component[key];
    if (value !== undefined && !allowed.includes(value as string))
      return `${label} ${key} must be one of ${allowed.join(", ")}`;
  }
  const { child, children } = component;
  if (child !== undefined && !isId(child)) return `${label} child must be a component id`;
  if (children !== undefined && !(Array.isArray(children) && children.every(isId)))
    return `${label} children must be an array of component ids`;
  return undefined;
};

// A value that is a literal of the right kind or a binding to the data model, and nothing that calls a function.
const isText = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const dynamic = (literal: (value: unknown) => boolean) => (value: unknown) =>
  literal(value) || isBinding(value);
const dynamicText = dynamic(isText);
const dynamicList = dynamic(
  (value) => Array.isArray(value) && value.length <= maxOptions && value.every(isText),
);
const exactly = (value: unknown, keys: string[]): value is Json =>
  isObject(value) && Object.keys(value).length === keys.length && keys.every((key) => key in value);
const isOption = (option: unknown) =>
  exactly(option, ["label", "value"]) && dynamicText(option.label) && isText(option.value);
const isTab = (tab: unknown) =>
  exactly(tab, ["title", "child"]) && dynamicText(tab.title) && isId(tab.child);
// A column's key names a field of every row, and a row is a plain object read by those keys.
const columnKey = /^[A-Za-z_][A-Za-z0-9_]*$/;
const isColumn = (column: unknown) =>
  isObject(column) &&
  !unexpected(column, ["key", "title", "sortable"]) &&
  typeof column.key === "string" &&
  columnKey.test(column.key) &&
  !forbiddenSegments.has(column.key) &&
  dynamicText(column.title) &&
  (column.sortable === undefined || typeof column.sortable === "boolean");
const isRow = (row: unknown) =>
  isObject(row) &&
  Object.values(row).every(isPlain) &&
  !Object.keys(row).some((key) => forbiddenSegments.has(key));
const listOf = (item: (value: unknown) => boolean, max: number) => (value: unknown) =>
  Array.isArray(value) && value.length >= 1 && value.length <= max && value.every(item);

// What each property of the interactive components may be, with the hint the model is told, and which
// must be there: the renderer drops a surface whose component lacks one, and the tool would report success.
type Shape = [guard: (value: unknown) => boolean, hint: string];
const shapes: Record<string, { required: string[]; values: Record<string, Shape> }> = {
  Icon: {
    required: ["name"],
    values: {
      name: [(v) => RENDER_UI_ICONS.includes(v as never), `one of ${RENDER_UI_ICONS.join(", ")}`],
    },
  },
  List: { required: ["children"], values: {} },
  Tabs: {
    required: ["tabs"],
    values: {
      tabs: [
        listOf(isTab, maxTabs),
        `1 to ${maxTabs} items of exactly { title, child }: a title text and a child id`,
      ],
    },
  },
  Modal: {
    required: ["trigger", "content"],
    values: { trigger: [isId, "a component id"], content: [isId, "a component id"] },
  },
  CheckBox: {
    required: ["label", "value"],
    values: {
      label: [dynamicText, "text or a binding"],
      value: [dynamic((v) => typeof v === "boolean"), "true, false or a binding"],
    },
  },
  ChoicePicker: {
    required: ["options", "value"],
    values: {
      label: [dynamicText, "text or a binding"],
      options: [
        listOf(isOption, maxOptions),
        `1 to ${maxOptions} items of exactly { label, value }: a label text and a value string`,
      ],
      value: [dynamicList, "a list of option value strings or a binding"],
      filterable: [(v) => typeof v === "boolean", "true or false"],
    },
  },
  Slider: {
    required: ["value", "max"],
    values: {
      label: [dynamicText, "text or a binding"],
      value: [dynamic(isNumber), "a number or a binding"],
      min: [isNumber, "a number"],
      max: [isNumber, "a number"],
      steps: [(v) => Number.isInteger(v) && (v as number) >= 1, "an integer of 1 or more"],
    },
  },
  DateTimeInput: {
    required: ["value"],
    values: {
      label: [dynamicText, "text or a binding"],
      value: [dynamicText, 'an ISO 8601 string ("" when unset) or a binding'],
      enableDate: [(v) => typeof v === "boolean", "true or false"],
      enableTime: [(v) => typeof v === "boolean", "true or false"],
      min: [dynamicText, "an ISO 8601 string or a binding"],
      max: [dynamicText, "an ISO 8601 string or a binding"],
    },
  },
  Table: {
    required: ["columns", "rows"],
    values: {
      label: [dynamicText, "text or a binding"],
      columns: [
        listOf(isColumn, maxColumns),
        `1 to ${maxColumns} items of { key, title, sortable? }: a key of letters, digits and _, a title text and true or false`,
      ],
      rows: [
        dynamic((v) => Array.isArray(v) && v.length <= maxRows && v.every(isRow)),
        `a list of at most ${maxRows} objects of text, number, boolean or null cells, or a binding`,
      ],
    },
  },
};

const checkShape = (name: string, component: Json): string | undefined => {
  const shape = shapes[name];
  if (!shape) return undefined;
  const label = `${name} "${String(component.id)}"`;
  const missing = shape.required.find((key) => component[key] === undefined);
  if (missing) return `${label} needs ${missing}`;
  for (const [key, [guard, hint]] of Object.entries(shape.values))
    if (component[key] !== undefined && !guard(component[key]))
      return `${label} ${key} must be ${hint}`;
  return undefined;
};

const checkComponent = (component: unknown): string | undefined => {
  if (!isObject(component)) return "a component must be an object";
  if (!isId(component.id))
    return "every component needs an id that is an identifier: letters, digits and _ only, not starting with a digit (no hyphen or space)";
  const name = component.component;
  const allowed =
    typeof name === "string" && Object.hasOwn(properties, name) ? properties[name] : undefined;
  if (!allowed)
    return `component "${String(name)}" is not allowed; use ${RENDER_UI_COMPONENTS.join(", ")}`;
  const extra = unexpected(component, allowed);
  if (extra) return `${name} "${component.id}" has an unexpected property "${extra}"`;
  const problem =
    checkValues(name as string, component) ??
    (name === "Button" ? checkAction(component.action) : undefined);
  if (problem) return problem;
  if (hasFunction(component)) return "function calls and function bindings are not allowed";
  if (hasUnsafeBinding(component)) return unsafeBindingMessage;
  return checkShape(name as string, component);
};

const checkMessage = (message: unknown): string | undefined => {
  if (!isObject(message)) return "a message must be an object";
  if (message.version !== "1.0") return 'every message needs version "1.0"';
  const keys = Object.keys(message).filter((key) => key !== "version");
  const kind = keys[0];
  if (keys.length !== 1 || !kind || !Object.hasOwn(payloadKeys, kind))
    return `a message must have exactly one of ${Object.keys(payloadKeys).join(", ")}`;
  const payload = message[kind];
  if (!isObject(payload)) return `${kind} must be an object`;
  if (typeof payload.surfaceId !== "string" || !payload.surfaceId)
    return `${kind} needs a string surfaceId`;
  const extra = unexpected(payload, payloadKeys[kind]!);
  if (extra) return `${kind} has an unexpected property "${extra}"`;
  if (kind === "updateDataModel" && payload.path !== undefined && !safePath(payload.path))
    return "updateDataModel path must be a JSON pointer starting with / and without __proto__, constructor or prototype";
  const components = payload.components;
  if (components !== undefined) {
    if (!Array.isArray(components)) return `${kind}.components must be an array`;
    // The renderer drops a whole message that has the same id twice, and the tool would report success.
    const ids = new Set<string>();
    for (const component of components) {
      const problem = checkComponent(component);
      if (problem) return problem;
      const { id } = component as { id: string };
      if (ids.has(id))
        return `component id "${id}" is used twice in one message; give each its own id`;
      ids.add(id);
    }
  }
  const data = kind === "updateDataModel" ? payload.value : payload.dataModel;
  if (hasFunction(data)) return "function calls and function bindings are not allowed in data";
  if (hasUnsafeBinding(data)) return unsafeBindingMessage;
  if (unsafeText([components, data]))
    return "text must be plain: no Markdown image or link syntax (![ or ]( ) and no HTML (<)";
  return undefined;
};

// The components each surface gets in this call.
const componentsBySurface = (messages: Json[]) => {
  const surfaces = new Map<string, Json[]>();
  for (const message of messages) {
    for (const kind of ["createSurface", "updateComponents"] as const) {
      const payload = message[kind];
      if (!isObject(payload)) continue;
      const surfaceId = payload.surfaceId as string;
      const components = (payload.components as Json[] | undefined) ?? [];
      surfaces.set(surfaceId, [...(surfaces.get(surfaceId) ?? []), ...components]);
    }
  }
  return surfaces;
};

// The renderer builds one node per reference, so each id may be referenced once and a surface is small:
// a few components cannot then expand into a huge tree.
const checkTree = (surfaces: Map<string, Json[]>): string | undefined => {
  for (const components of surfaces.values()) {
    if (components.length > maxComponents)
      return `a surface has more than ${maxComponents} components in one call`;
    const seen = new Set<string>();
    for (const component of components) {
      const tabs = (component.tabs as { child?: unknown }[] | undefined) ?? [];
      const refs = [
        component.child,
        component.trigger,
        component.content,
        ...((component.children as unknown[] | undefined) ?? []),
        ...tabs.map((tab) => tab.child),
      ];
      for (const ref of refs.filter((id): id is string => id !== undefined)) {
        if (seen.has(ref))
          return `component "${ref}" is a child more than one time; use each id once as a child`;
        seen.add(ref);
      }
    }
  }
  return undefined;
};

const missingRoot = (messages: Json[], surfaces: Map<string, Json[]>): string | undefined =>
  messages
    .map((message) => message.createSurface)
    .filter(isObject)
    .map((payload) => payload.surfaceId as string)
    .find((surfaceId) => !surfaces.get(surfaceId)?.some((component) => component.id === "root"));

const withCatalog = (message: Json): Json => {
  const { createSurface } = message;
  return isObject(createSurface)
    ? { ...message, createSurface: { ...createSurface, catalogId: RENDER_UI_CATALOG_ID } }
    : message;
};

const invalid = (detail: string) => ({ error: "invalid_a2ui", detail });

// The messages of a surface the model wants shown, or `{ error }` for it to fix and send again.
// Only what this returns reaches the chat.
export const validateRenderUi = (messages: unknown[]) => {
  if (messages.length < 1 || messages.length > maxMessages)
    return invalid(`send 1 to ${maxMessages} messages`);
  if (tooDeep(messages))
    return invalid(`the messages are nested more than ${maxDepth} levels deep`);
  if (new TextEncoder().encode(JSON.stringify(messages)).length > maxBytes)
    return invalid("the messages are over 64 KiB; send less");
  for (const message of messages) {
    const problem = checkMessage(message);
    if (problem) return invalid(problem);
  }
  const typed = messages as Json[];
  const surfaces = componentsBySurface(typed);
  const treeProblem = checkTree(surfaces);
  if (treeProblem) return invalid(treeProblem);
  const surface = missingRoot(typed, surfaces);
  if (surface)
    return invalid(`surface "${surface}" needs a component with id "root" in the same call`);
  return { messages: typed.map(withCatalog) };
};

export const RENDER_UI_EXAMPLE = [
  { version: "1.0", createSurface: { surfaceId: "form", catalogId: RENDER_UI_CATALOG_ID } },
  {
    version: "1.0",
    updateComponents: {
      surfaceId: "form",
      components: [
        { id: "root", component: "Card", child: "body" },
        { id: "body", component: "Column", children: ["title", "name", "send"] },
        { id: "title", component: "Text", text: "Your name", variant: "body" },
        { id: "name", component: "TextField", label: "Name", value: { "@path": "/name" } },
        {
          id: "send",
          component: "Button",
          child: "send_label",
          variant: "primary",
          action: {
            event: {
              name: "submit_name",
              userMessage: "Send name",
              context: { name: { "@path": "/name" } },
            },
          },
        },
        { id: "send_label", component: "Text", text: "Send" },
      ],
    },
  },
];

export const RENDER_UI_INSTRUCTION = [
  `Use ${RENDER_UI_TOOL} to show a small interactive form or card next to your answer when plain text is not enough.`,
  `Send A2UI 1.0 messages: each is { "version": "1.0", <one of createSurface | updateComponents | updateDataModel | deleteSurface>: {...} }.`,
  `createSurface needs a surfaceId; give the surface a component with id "root" in the same call.`,
  `Allowed components: ${RENDER_UI_COMPONENTS.join(", ")}. Children are referenced by id (Column, Row and List: "children": [ids]; Card and Button: "child": id; Tabs: "tabs": [{ "title", "child": id }], at most ${maxTabs}; Modal: "trigger": id, which opens the dialog and sends no action, and "content": id).`,
  `Inputs keep their value in the data model: give CheckBox, Slider, ChoicePicker (a list of the chosen option values) and DateTimeInput (an ISO 8601 string, "" when unset) a "value" of { "@path": "/x" }, set the starting values with updateDataModel or the createSurface dataModel, and return them through a Button action context of { "@path": "/x" } bindings. ChoicePicker takes "options": [{ "label", "value" }], at most ${maxOptions}. Slider needs "max".`,
  `Table: "columns": [{ "key", "title", "sortable"? }], at most ${maxColumns}, and "rows": a list of objects keyed by the column keys with text, number, boolean or null cells, at most ${maxRows}, or a { "@path": "/x" } binding to one; a sortable column sorts the rows when its header is pressed. A Table has a frame of its own: show it alone, as the root or in a Column under its title Text, and use a Card only when the Table is one part of a larger composition, with inputs, Buttons or other content.`,
  `Icon's "name" is one of: ${RENDER_UI_ICONS.join(", ")}.`,
  `A surface is part of your answer, not a copy of it: when it shows data (a Table, a list, a form), do not repeat that data in your text as a Markdown table or list; write at most a sentence that says what to notice.`,
  `Text is plain text only: no Markdown, no links, no images, no HTML. A Button needs "action": { "event": { "name", "userMessage"?, "context"? } } and nothing else; function calls are rejected. The event context holds plain values or { "@path": "/x" } bindings only.`,
  `Use each component id as a child once, and send at most ${maxComponents} components per surface in a call. Enum properties take the catalog's values (Text variant: caption or body; Button variant: default, primary or borderless).`,
  `When the user presses a button you get a user message {"version":"1.0","action":{"name","surfaceId","sourceComponentId","context"}}: answer it, and change the surface with updateComponents or updateDataModel instead of creating it again.`,
  `If the tool returns an error, fix the messages and call it again. Example: ${JSON.stringify(RENDER_UI_EXAMPLE)}`,
].join("\n");

// Some models send a long array argument as its JSON text. The declaration still says array; JSON text
// that is not an array falls through to the array check and is rejected there. Text that is not JSON
// says so, with the parser's reason, because the type error alone made a model resend the same text.
const jsonText = (value: unknown, ctx: z.core.$RefinementCtx) => {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    ctx.issues.push({
      code: "custom",
      input: value,
      message: `messages is not valid JSON (${reason}); send the messages as an array, not as text`,
    });
    return z.NEVER;
  }
};

export const createRenderUiTool = () =>
  new FunctionTool({
    name: RENDER_UI_TOOL,
    description:
      "Shows an interactive A2UI surface (text, layout, card, button, inputs, tabs, modal, icons, table) in the chat. Returns the validated messages, or an error to fix and send again.",
    parameters: z.object({
      messages: z
        .preprocess(jsonText, z.array(z.record(z.string(), z.unknown())))
        .describe("A2UI 1.0 messages."),
    }),
    execute: ({ messages }) => validateRenderUi(messages),
  });

// A model that cannot write valid messages called render_ui 37 times until the run's time budget
// ended it, with no answer. After this many failed calls in one invocation the tool is no longer
// offered, so the model answers in text. Failures are counted, not consecutive ones: a model that
// alternates between a broken surface and a tiny valid one is stopped too.
export const MAX_RENDER_UI_FAILURES = 3;

const withoutRenderUi = (tools: NonNullable<LlmRequest["config"]>["tools"]) =>
  (tools ?? []).flatMap((tool) => {
    if (!("functionDeclarations" in tool)) return [tool];
    const functionDeclarations = (tool.functionDeclarations ?? []).filter(
      ({ name }) => name !== RENDER_UI_TOOL,
    );
    return functionDeclarations.length ? [{ ...tool, functionDeclarations }] : [];
  });

export const limitRenderUiRetries: SingleBeforeModelCallback = ({ context, request }) => {
  const failures = context.invocationContext.session.events
    .filter((event) => event.invocationId === context.invocationId)
    .flatMap(getFunctionResponses)
    .filter(({ name, response }) => name === RENDER_UI_TOOL && response?.error !== undefined);
  if (failures.length < MAX_RENDER_UI_FAILURES) return undefined;
  request.config = { ...request.config, tools: withoutRenderUi(request.config?.tools) };
  appendInstructions(request, [
    `${RENDER_UI_TOOL} is unavailable: it failed ${failures.length} times. Do not call it; answer in text.`,
  ]);
  return undefined;
};
