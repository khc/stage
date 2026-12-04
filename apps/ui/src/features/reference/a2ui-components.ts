// The A2UI 1.0 Basic catalog's components as `render_ui` allows them (SURFACE_COMPONENTS), with example
// surfaces to look at and tune. Each example is the component list of one surface; `root` is its entry.
export type Component = { id: string; component: string } & Record<string, unknown>;
export type Example = { title: string; components: Component[] };
export type ComponentDoc = {
  name: string;
  summary: string;
  properties: string;
  examples: Example[];
};

// The catalog the tool forces (RENDER_UI_CATALOG_ID); a test keeps the two equal.
const CATALOG_ID = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

export const toMessages = ({ components }: Example) => [
  { version: "1.0", createSurface: { surfaceId: "example", catalogId: CATALOG_ID } },
  { version: "1.0", updateComponents: { surfaceId: "example", components } },
];

const text = (id: string, value: string, variant?: "body" | "caption"): Component => ({
  id,
  component: "Text",
  text: value,
  ...(variant && { variant }),
});
const column = (
  id: string,
  children: string[],
  extra: Record<string, unknown> = {},
): Component => ({
  id,
  component: "Column",
  children,
  ...extra,
});
const row = (id: string, children: string[], extra: Record<string, unknown> = {}): Component => ({
  id,
  component: "Row",
  children,
  ...extra,
});
const button = (id: string, label: string, variant?: string): Component[] => [
  {
    id,
    component: "Button",
    child: `${id}_label`,
    ...(variant && { variant }),
    action: { event: { name: `press_${id}`, userMessage: label } },
  },
  text(`${id}_label`, label),
];
const field = (id: string, label: string, extra: Record<string, unknown> = {}): Component => ({
  id,
  component: "TextField",
  label,
  // The field's text lives in the surface's data model under its own id.
  value: { "@path": `/${id}` },
  ...extra,
});

export const a2uiComponents: ComponentDoc[] = [
  {
    name: "Text",
    summary: "A run of plain text. Markdown, links and images are not rendered.",
    properties: "text, variant (body, caption)",
    examples: [
      { title: "Body", components: [text("root", "The agent's answer, in body text.", "body")] },
      {
        title: "Caption",
        components: [text("root", "A caption sits under a value or a field.", "caption")],
      },
      { title: "No variant", components: [text("root", "Text without a variant.")] },
    ],
  },
  {
    name: "Column",
    summary: "Stacks its children top to bottom.",
    properties: "children, justify, align (start, center, end, stretch)",
    examples: [
      {
        title: "Default",
        components: [
          column("root", ["a", "b", "c"]),
          text("a", "First", "body"),
          text("b", "Second", "body"),
          text("c", "Third", "caption"),
        ],
      },
      {
        title: "Centered",
        components: [
          column("root", ["a", "b"], { align: "center" }),
          text("a", "Centered title", "body"),
          text("b", "and its caption", "caption"),
        ],
      },
    ],
  },
  {
    name: "Row",
    summary: "Lays its children out side by side.",
    properties:
      "children, justify (start, center, end, spaceBetween, spaceAround, spaceEvenly, stretch), align",
    examples: [
      {
        title: "Start",
        components: [row("root", ["a", "b"]), text("a", "Left", "body"), text("b", "Next", "body")],
      },
      {
        title: "Space between",
        components: [
          row("root", ["a", "b"], { justify: "spaceBetween" }),
          text("a", "Name", "caption"),
          text("b", "Value", "body"),
        ],
      },
    ],
  },
  {
    name: "Card",
    summary: "Frames one child, usually a Column, as a unit.",
    properties: "child",
    examples: [
      {
        title: "Titled card",
        components: [
          { id: "root", component: "Card", child: "body" },
          column("body", ["title", "note"]),
          text("title", "Order 1042", "body"),
          text("note", "Shipped on Monday.", "caption"),
        ],
      },
    ],
  },
  {
    name: "Divider",
    summary: "A thin rule between two groups.",
    properties: "axis (horizontal, vertical)",
    examples: [
      {
        title: "Horizontal",
        components: [
          column("root", ["a", "rule", "b"]),
          text("a", "Above the rule", "body"),
          { id: "rule", component: "Divider", axis: "horizontal" },
          text("b", "Below the rule", "body"),
        ],
      },
      {
        title: "Vertical",
        components: [
          row("root", ["a", "rule", "b"], { align: "center" }),
          text("a", "Left", "body"),
          { id: "rule", component: "Divider", axis: "vertical" },
          text("b", "Right", "body"),
        ],
      },
    ],
  },
  {
    name: "Button",
    summary: "Sends an action to the agent as the user's next message when pressed.",
    properties: "child, variant (default, primary, borderless), action",
    examples: [
      {
        title: "Variants",
        components: [
          row("root", ["d", "p", "b"]),
          ...button("d", "Default", "default"),
          ...button("p", "Primary", "primary"),
          ...button("b", "Borderless", "borderless"),
        ],
      },
      {
        title: "No variant",
        components: [column("root", ["send"]), ...button("send", "Send")],
      },
    ],
  },
  {
    name: "TextField",
    summary: "Collects a value; its text goes to the agent through an action's context.",
    properties: "label, value, placeholder, variant (shortText, longText, number, obscured)",
    examples: [
      {
        title: "Short text",
        components: [field("root", "Name", { variant: "shortText", placeholder: "Ada Lovelace" })],
      },
      {
        title: "Long text",
        components: [field("root", "Notes", { variant: "longText", placeholder: "Anything else" })],
      },
      { title: "Number", components: [field("root", "Quantity", { variant: "number" })] },
      { title: "Obscured", components: [field("root", "Token", { variant: "obscured" })] },
    ],
  },
];

// Components together, the way an agent builds a surface.
export const compositions: Example[] = [
  {
    title: "Form",
    components: [
      { id: "root", component: "Card", child: "body" },
      column("body", ["title", "name", "notes", "send"]),
      text("title", "Contact", "body"),
      field("name", "Name", { variant: "shortText" }),
      field("notes", "Notes", { variant: "longText" }),
      ...button("send", "Send", "primary"),
    ],
  },
  {
    title: "Summary",
    components: [
      { id: "root", component: "Card", child: "body" },
      column("body", ["title", "rule", "line1", "line2", "actions"]),
      text("title", "Invoice 2024-18", "body"),
      { id: "rule", component: "Divider", axis: "horizontal" },
      row("line1", ["l1k", "l1v"], { justify: "spaceBetween" }),
      text("l1k", "Amount", "caption"),
      text("l1v", "$420.00", "body"),
      row("line2", ["l2k", "l2v"], { justify: "spaceBetween" }),
      text("l2k", "Due", "caption"),
      text("l2v", "Friday", "body"),
      row("actions", ["pay", "later"], { justify: "end" }),
      ...button("pay", "Pay now", "primary"),
      ...button("later", "Remind me", "borderless"),
    ],
  },
];
