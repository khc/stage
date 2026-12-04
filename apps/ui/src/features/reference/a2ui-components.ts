// The A2UI 1.0 Basic catalog's components as `render_ui` allows them (SURFACE_COMPONENTS), with example
// surfaces to look at and tune. Each example is the component list of one surface; `root` is its entry.
export type Component = { id: string; component: string } & Record<string, unknown>;
// `data` is the surface's starting data model: what the inputs' bindings read.
export type Example = {
  title: string;
  components: Component[];
  data?: Record<string, unknown>;
};
export type ComponentDoc = {
  name: string;
  summary: string;
  properties: string;
  examples: Example[];
};

// The catalog the tool forces (RENDER_UI_CATALOG_ID); a test keeps the two equal.
const CATALOG_ID = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

export const toMessages = ({ components, data }: Example) => [
  {
    version: "1.0",
    createSurface: {
      surfaceId: "example",
      catalogId: CATALOG_ID,
      ...(data && { dataModel: data }),
    },
  },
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
const icon = (id: string, name: string): Component => ({ id, component: "Icon", name });
const choice = (id: string, extra: Record<string, unknown> = {}): Component => ({
  id,
  component: "ChoicePicker",
  options: [
    { label: "Red", value: "red" },
    { label: "Green", value: "green" },
    { label: "Blue", value: "blue" },
  ],
  value: { "@path": `/${id}` },
  ...extra,
});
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
    summary:
      "Frames one child, usually a Column, as a unit. Buttons, or a Row of Buttons, at the end of the Column become the card's footer.",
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
      {
        title: "With actions",
        components: [
          { id: "root", component: "Card", child: "body" },
          column("body", ["title", "note", "actions"]),
          text("title", "Order 1042", "body"),
          text("note", "Ready to ship to Ada Lovelace.", "caption"),
          row("actions", ["ship", "hold"], { justify: "end" }),
          ...button("ship", "Ship now", "primary"),
          ...button("hold", "Hold", "borderless"),
        ],
      },
      {
        title: "Side by side, by weight",
        components: [
          row("root", ["wide", "narrow"], { align: "stretch" }),
          { id: "wide", component: "Card", child: "wide_body", weight: 2 },
          column("wide_body", ["wide_title"]),
          text("wide_title", "Twice the width", "body"),
          { id: "narrow", component: "Card", child: "narrow_body", weight: 1 },
          column("narrow_body", ["narrow_title"]),
          text("narrow_title", "Once", "body"),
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
  {
    name: "Icon",
    summary: "One of the catalog's built-in icons, drawn from a self-hosted font.",
    properties: "name (one of 59 built-in names)",
    examples: [
      {
        title: "Names",
        components: [
          row("root", ["i1", "i2", "i3", "i4", "i5", "i6"]),
          icon("i1", "check"),
          icon("i2", "warning"),
          icon("i3", "info"),
          icon("i4", "error"),
          icon("i5", "star"),
          icon("i6", "calendarToday"),
        ],
      },
      {
        title: "In a button",
        components: [
          row("root", ["a", "b"]),
          { id: "a", component: "Button", child: "a_icon", action: { event: { name: "press_a" } } },
          icon("a_icon", "refresh"),
          {
            id: "b",
            component: "Button",
            child: "b_icon",
            variant: "primary",
            action: { event: { name: "press_b" } },
          },
          icon("b_icon", "send"),
        ],
      },
    ],
  },
  {
    name: "List",
    summary: "Repeats its children vertically or horizontally.",
    properties: "children, direction (vertical, horizontal), align",
    examples: [
      {
        title: "Vertical",
        components: [
          { id: "root", component: "List", children: ["r1", "r2", "r3"] },
          row("r1", ["i1", "t1"]),
          icon("i1", "check"),
          text("t1", "Pack the bags", "body"),
          row("r2", ["i2", "t2"]),
          icon("i2", "check"),
          text("t2", "Book the train", "body"),
          row("r3", ["i3", "t3"]),
          icon("i3", "calendarToday"),
          text("t3", "Leave on Friday", "body"),
        ],
      },
      {
        title: "Horizontal",
        components: [
          { id: "root", component: "List", direction: "horizontal", children: ["a", "b", "c"] },
          text("a", "Mon", "body"),
          text("b", "Tue", "body"),
          text("c", "Wed", "body"),
        ],
      },
    ],
  },
  {
    name: "Tabs",
    summary: "Titled panels, one shown at a time; up to 10.",
    properties: "tabs (1 to 10 of { title, child })",
    examples: [
      {
        title: "Three tabs",
        components: [
          {
            id: "root",
            component: "Tabs",
            tabs: [
              { title: "Summary", child: "summary" },
              { title: "Details", child: "details" },
              { title: "History", child: "history" },
            ],
          },
          text("summary", "Three items, one due Friday.", "body"),
          text("details", "Each item has an owner and a date.", "body"),
          text("history", "Created on Monday.", "caption"),
        ],
      },
    ],
  },
  {
    name: "Modal",
    summary: "A trigger that opens its content in a dialog.",
    properties: "trigger, content",
    examples: [
      {
        title: "Confirm",
        components: [
          { id: "root", component: "Modal", trigger: "open", content: "body" },
          ...button("open", "Delete the draft"),
          column("body", ["title", "note"]),
          text("title", "Delete the draft?", "body"),
          text("note", "This cannot be undone.", "caption"),
        ],
      },
    ],
  },
  {
    name: "CheckBox",
    summary: "A true or false choice kept in the data model.",
    properties: "label, value (true, false or a binding)",
    examples: [
      {
        title: "Checked",
        data: { agree: true },
        components: [
          {
            id: "root",
            component: "CheckBox",
            label: "I agree to the terms",
            value: { "@path": "/agree" },
          },
        ],
      },
      {
        title: "Unchecked",
        data: { news: false },
        components: [
          {
            id: "root",
            component: "CheckBox",
            label: "Send me the newsletter",
            value: { "@path": "/news" },
          },
        ],
      },
    ],
  },
  {
    name: "ChoicePicker",
    summary: "Chooses among options as a list, chips or a filterable list.",
    properties:
      "label, options (1 to 50 of { label, value }), value (list or binding), variant (mutuallyExclusive, multipleSelection), displayStyle (checkbox, chips), filterable",
    examples: [
      {
        title: "One of",
        data: { root: ["green"] },
        components: [choice("root", { label: "Colour", variant: "mutuallyExclusive" })],
      },
      {
        title: "Several, as chips",
        data: { root: ["red", "blue"] },
        components: [
          choice("root", { label: "Colours", variant: "multipleSelection", displayStyle: "chips" }),
        ],
      },
      {
        title: "Filterable",
        data: { root: [] },
        components: [
          choice("root", { label: "Colour", variant: "multipleSelection", filterable: true }),
        ],
      },
    ],
  },
  {
    name: "Slider",
    summary: "A number between min and max, optionally in steps.",
    properties: "label, value (number or binding), min, max, steps",
    examples: [
      {
        title: "Range",
        data: { volume: 40 },
        components: [
          {
            id: "root",
            component: "Slider",
            label: "Volume",
            value: { "@path": "/volume" },
            min: 0,
            max: 100,
          },
        ],
      },
      {
        title: "In steps",
        data: { rating: 3 },
        components: [
          {
            id: "root",
            component: "Slider",
            label: "Rating",
            value: { "@path": "/rating" },
            min: 1,
            max: 5,
            steps: 4,
          },
        ],
      },
    ],
  },
  {
    name: "DateTimeInput",
    summary: "A date, a time or both, as an ISO 8601 string in the data model.",
    properties: "label, value, enableDate, enableTime, min, max",
    examples: [
      {
        title: "Date",
        data: { day: "2025-06-15" },
        components: [
          {
            id: "root",
            component: "DateTimeInput",
            label: "Day",
            value: { "@path": "/day" },
            enableDate: true,
          },
        ],
      },
      {
        title: "Time",
        data: { at: "09:30:00" },
        components: [
          {
            id: "root",
            component: "DateTimeInput",
            label: "Time",
            value: { "@path": "/at" },
            enableTime: true,
          },
        ],
      },
      {
        title: "Date and time, limited",
        data: { when: "" },
        components: [
          {
            id: "root",
            component: "DateTimeInput",
            label: "When",
            value: { "@path": "/when" },
            enableDate: true,
            enableTime: true,
            min: "2025-01-01T00:00:00",
            max: "2025-12-31T23:59:59",
          },
        ],
      },
    ],
  },
  {
    name: "Table",
    summary:
      "Stage's own component, not the Basic catalog's: a header of column names over rows of plain cells. A column marked sortable sorts the rows when its name is pressed: ascending, descending, then the given order. Rows are paged ten to a page.",
    properties: "label, columns (key, title, sortable), rows",
    examples: [
      {
        title: "Sortable columns",
        components: [
          {
            id: "root",
            component: "Table",
            label: "Stock",
            columns: [
              { key: "item", title: "Item", sortable: true },
              { key: "qty", title: "Quantity", sortable: true },
              { key: "note", title: "Note" },
            ],
            rows: [
              { item: "Pear", qty: 10, note: "Ripe" },
              { item: "Apple", qty: 9 },
              { item: "Fig", qty: 100, note: "Dried" },
              { item: "Cherry", qty: null, note: "Out of season" },
            ],
          },
        ],
      },
      {
        title: "Rows from the data model",
        data: {
          orders: [
            { id: "1042", customer: "Ada Lovelace", total: 120.5 },
            { id: "1043", customer: "Grace Hopper", total: 89 },
            { id: "1044", customer: "Alan Turing", total: 240 },
          ],
        },
        components: [
          {
            id: "root",
            component: "Table",
            columns: [
              { key: "id", title: "Order" },
              { key: "customer", title: "Customer", sortable: true },
              { key: "total", title: "Total", sortable: true },
            ],
            rows: { "@path": "/orders" },
          },
        ],
      },
      {
        title: "Twelve rows, paged",
        components: [
          {
            id: "root",
            component: "Table",
            columns: [
              { key: "month", title: "Month" },
              { key: "visits", title: "Visits", sortable: true },
            ],
            rows: [
              "January",
              "February",
              "March",
              "April",
              "May",
              "June",
              "July",
              "August",
              "September",
              "October",
              "November",
              "December",
            ].map((month, i) => ({ month, visits: (i * 37 + 11) % 100 })),
          },
        ],
      },
      {
        title: "No rows",
        components: [
          { id: "root", component: "Table", columns: [{ key: "a", title: "Name" }], rows: [] },
        ],
      },
    ],
  },
];

// Components together, the way an agent builds a surface.
export const compositions: Example[] = [
  {
    title: "Booking",
    data: { colour: ["green"], when: "", seats: 2, news: false },
    components: [
      { id: "root", component: "Card", child: "body" },
      column("body", ["title", "colour", "when", "seats", "news", "send"]),
      text("title", "Book a table", "body"),
      choice("colour", { label: "Room", variant: "mutuallyExclusive" }),
      {
        id: "when",
        component: "DateTimeInput",
        label: "When",
        value: { "@path": "/when" },
        enableDate: true,
        enableTime: true,
      },
      {
        id: "seats",
        component: "Slider",
        label: "Seats",
        value: { "@path": "/seats" },
        min: 1,
        max: 12,
        steps: 11,
      },
      { id: "news", component: "CheckBox", label: "Send a reminder", value: { "@path": "/news" } },
      {
        id: "send",
        component: "Button",
        child: "send_label",
        variant: "primary",
        action: {
          event: {
            name: "book",
            context: {
              room: { "@path": "/colour" },
              when: { "@path": "/when" },
              seats: { "@path": "/seats" },
              reminder: { "@path": "/news" },
            },
          },
        },
      },
      text("send_label", "Book"),
    ],
  },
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
