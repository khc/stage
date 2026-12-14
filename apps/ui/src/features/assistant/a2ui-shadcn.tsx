import {
  createComponentImplementation,
  useSignalValue,
  type NodeViewProps,
  type ReactComponentImplementation,
} from "@a2ui/react";
import {
  CardApi,
  CheckBoxApi,
  ChoicePickerApi,
  DateTimeInputApi,
  ModalApi,
  SliderApi,
  TabsApi,
  computed,
  getValue,
  isComponentNode,
} from "@a2ui/web_core/v1_0";
import { format } from "date-fns";
import { CalendarIcon } from "lucide-react";
import {
  createContext,
  useContext,
  useId,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { Button } from "@stage/ui/components/button";
import { Calendar } from "@stage/ui/components/calendar";
import { Card, CardContent, CardFooter } from "@stage/ui/components/card";
import { Checkbox } from "@stage/ui/components/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@stage/ui/components/dialog";
import { Input } from "@stage/ui/components/input";
import { Label } from "@stage/ui/components/label";
import { Popover, PopoverContent, PopoverTrigger } from "@stage/ui/components/popover";
import { RadioGroup, RadioGroupItem } from "@stage/ui/components/radio-group";
import { Slider } from "@stage/ui/components/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@stage/ui/components/tabs";
import { ToggleGroup, ToggleGroupItem } from "@stage/ui/components/toggle-group";
import { cn } from "@stage/ui/utils";

// The Basic catalog's own parts for these components are Lit elements with native controls. These are the
// same components, same properties and same data-model bindings, drawn with the app's shadcn parts, so a
// surface looks and behaves like the rest of the app. Each one is built from the catalog's own `*Api`, so
// the schema the tool and the processor validate against does not change.

type ChildRef = string | { id: string; basePath?: string };
type Build = (id: string, basePath?: string) => ReactNode;

const buildRef = (build: Build, ref: ChildRef | undefined) =>
  ref === undefined ? null : typeof ref === "string" ? build(ref) : build(ref.id, ref.basePath);

// The Lit parts take `weight` as their flex share in a Row or Column; these parts must as well.
export const weightStyle = (weight: unknown): CSSProperties | undefined =>
  typeof weight === "number" ? { flex: String(weight) } : undefined;

// True while an agent run is going: the surface is inert then, and so is a dialog portalled out of it.
export const RunningContext = createContext(false);

// Validation messages of a component, tied to its control by the refs the renderer provides.
function Errors({
  errors,
  errorsRef,
}: {
  errors?: string[];
  errorsRef?: (element: Element | null) => void;
}) {
  if (!errors?.length) return null;
  return (
    <p ref={errorsRef} role="alert" className="text-xs text-destructive">
      {errors.join(" ")}
    </p>
  );
}

type Node = NodeViewProps["node"];
const isNode = (value: unknown): value is Node => isComponentNode(value);
const isButton = (node: Node) => node.type === "Button";

// A Button, or a Row of nothing but Buttons: what a card shows as its actions. Reads signals, so a
// `computed` over it follows the nodes it looks at.
const isActions = (node: Node) => {
  if (isButton(node)) return true;
  if (node.type !== "Row") return false;
  const kids = getValue(node.props).children;
  return (
    Array.isArray(kids) && kids.length > 0 && kids.every((kid) => isNode(kid) && isButton(kid))
  );
};

type Split = { body: Node[]; footer: Node[]; justify?: string; align?: string };

// A card whose child is a Column ends in actions: the trailing Buttons or Rows of Buttons are its footer,
// the rest its content. A card that is all actions, or has none, is drawn whole.
export const splitColumn = (node: Node): Split | undefined => {
  if (node.type !== "Column") return undefined;
  const { children, justify, align } = getValue(node.props);
  if (!Array.isArray(children) || !children.every(isNode)) return undefined;
  const kids = children as Node[];
  let at = kids.length;
  while (at > 0 && isActions(kids[at - 1]!)) at--;
  if (at === 0 || at === kids.length) return undefined;
  return {
    body: kids.slice(0, at),
    footer: kids.slice(at),
    justify: justify as string,
    align: align as string,
  };
};

const JUSTIFY: Record<string, string> = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  spaceBetween: "space-between",
  spaceAround: "space-around",
  spaceEvenly: "space-evenly",
  stretch: "stretch",
};
const ALIGN: Record<string, string> = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  stretch: "stretch",
  baseline: "baseline",
};

function CardBody({ node, buildChild }: NodeViewProps & { node: Node }) {
  const split = useSignalValue(useMemo(() => computed(() => splitColumn(node)), [node]));
  if (!split) return <CardContent>{buildChild(node)}</CardContent>;
  const style: CSSProperties = {
    justifyContent: split.justify ? JUSTIFY[split.justify] : undefined,
    alignItems: split.align ? ALIGN[split.align] : undefined,
  };
  return (
    <>
      <CardContent className="flex flex-col gap-3" style={style}>
        {split.body.map((kid) => buildChild(kid))}
      </CardContent>
      {/* A Row of Buttons fills the footer, so its own `justify` places them. */}
      <CardFooter className="flex-wrap gap-2 [&>a2ui-basic-row]:flex-1">
        {split.footer.map((kid) => buildChild(kid))}
      </CardFooter>
    </>
  );
}

function CardNode({ node, buildChild }: NodeViewProps) {
  const { child, accessibility, weight } = useSignalValue(node.props) as {
    child?: unknown;
    accessibility?: { label?: string };
    weight?: number;
  };
  const label = accessibility?.label;
  return (
    <Card role={label ? "region" : undefined} aria-label={label} style={weightStyle(weight)}>
      {isNode(child) ? <CardBody node={child} buildChild={buildChild} /> : null}
    </Card>
  );
}

// Its own view, because the card looks at its child's node, which a bound-props component never sees.
const CardView: ReactComponentImplementation = {
  ...createComponentImplementation(CardApi, () => null),
  view: CardNode,
};

const CheckBox = createComponentImplementation(
  CheckBoxApi,
  ({ props, accessibilityRef, validationErrorsRef }) => {
    const id = useId();
    return (
      <div className="flex flex-col gap-1" style={weightStyle(props.weight)}>
        <div className="flex items-center gap-2">
          <Checkbox
            id={id}
            ref={accessibilityRef}
            checked={props.value === true}
            onCheckedChange={(checked) => props.setValue?.(checked)}
            aria-invalid={props.isValid === false || undefined}
          />
          <Label htmlFor={id}>{props.label}</Label>
        </div>
        <Errors errors={props.validationErrors} errorsRef={validationErrorsRef} />
      </div>
    );
  },
);

const Slide = createComponentImplementation(
  SliderApi,
  ({ props, accessibilityRef, validationErrorsRef }) => {
    const labelId = useId();
    const min = props.min ?? 0;
    const max = props.max ?? 100;
    const steps = (props as { steps?: number }).steps;
    const step = typeof steps === "number" && steps > 0 && max > min ? (max - min) / steps : 1;
    const value = typeof props.value === "number" ? props.value : min;
    return (
      <div className="flex flex-col gap-2" style={weightStyle(props.weight)}>
        <div className="flex items-center justify-between text-sm font-medium">
          <span id={labelId}>{props.label}</span>
          <span className="text-muted-foreground tabular-nums">{value}</span>
        </div>
        <Slider
          ref={accessibilityRef as never}
          aria-labelledby={labelId}
          min={min}
          max={max}
          step={step}
          value={[value]}
          onValueChange={(next) => props.setValue?.(Array.isArray(next) ? (next[0] ?? min) : next)}
        />
        <Errors errors={props.validationErrors} errorsRef={validationErrorsRef} />
      </div>
    );
  },
);

type Option = { label: string; value: string };

const ChoicePicker = createComponentImplementation(
  ChoicePickerApi,
  ({ props, accessibilityRef, validationErrorsRef }) => {
    const labelId = useId();
    const [filter, setFilter] = useState("");
    const selected = Array.isArray(props.value)
      ? (props.value as string[])
      : typeof props.value === "string"
        ? [props.value]
        : [];
    const multiple = props.variant === "multipleSelection";
    const chips = props.displayStyle === "chips";
    const all = (props.options ?? []) as Option[];
    const options = all.filter(
      (option) =>
        !props.filterable ||
        filter === "" ||
        String(option.label).toLowerCase().includes(filter.toLowerCase()),
    );
    const set = (next: string[]) => props.setValue?.(next);
    const toggle = (value: string) =>
      multiple
        ? set(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value])
        : set([value]);
    const invalid = props.isValid === false || undefined;

    return (
      <div className="flex flex-col gap-2" style={weightStyle(props.weight)}>
        {props.label ? (
          <span id={labelId} className="text-sm font-medium">
            {props.label}
          </span>
        ) : null}
        {props.filterable ? (
          <Input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Filter options…"
            aria-label="Filter options"
            className="max-md:h-11"
          />
        ) : null}
        {chips ? (
          <ToggleGroup
            multiple={multiple}
            variant="outline"
            size="sm"
            spacing={1}
            className="flex-wrap"
            aria-labelledby={props.label ? labelId : undefined}
            aria-invalid={invalid}
            value={selected}
            onValueChange={(next) => {
              // One of several keeps its choice: pressing the chosen chip again does not clear it.
              if (multiple || next.length) set(next as string[]);
            }}
          >
            {options.map((option) => (
              <ToggleGroupItem
                key={option.value}
                value={option.value}
                className="rounded-full data-pressed:border-primary data-pressed:bg-primary data-pressed:text-primary-foreground max-md:h-9"
              >
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ) : multiple ? (
          <div
            role="group"
            aria-labelledby={props.label ? labelId : undefined}
            className="flex flex-col gap-2"
          >
            {options.map((option) => (
              <OptionRow key={option.value} label={option.label}>
                {(id) => (
                  <Checkbox
                    id={id}
                    checked={selected.includes(option.value)}
                    onCheckedChange={() => toggle(option.value)}
                  />
                )}
              </OptionRow>
            ))}
          </div>
        ) : (
          <RadioGroup
            ref={accessibilityRef as never}
            aria-labelledby={props.label ? labelId : undefined}
            aria-invalid={invalid}
            value={selected[0] ?? ""}
            onValueChange={(next) => set([String(next)])}
          >
            {options.map((option) => (
              <OptionRow key={option.value} label={option.label}>
                {(id) => <RadioGroupItem id={id} value={option.value} />}
              </OptionRow>
            ))}
          </RadioGroup>
        )}
        <Errors errors={props.validationErrors} errorsRef={validationErrorsRef} />
      </div>
    );
  },
);

function OptionRow({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      {children(id)}
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  );
}

// "2025-06-15T09:30:00" holds a date and a time; a lone "2025-06-15" or "09:30" holds one of them.
export const part = (value: string, kind: "date" | "time") => {
  const [date, time] = value.includes("T") ? value.split("T") : [value, value];
  if (kind === "date")
    return (value.includes("T") || value.includes("-") ? date : "")?.slice(0, 10) ?? "";
  return (value.includes("T") || value.includes(":") ? time : "")?.slice(0, 5) ?? "";
};

// A date whose parts do not round-trip (2025-13-45) is no date, not the next valid one.
export const toDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return undefined;
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d
    ? date
    : undefined;
};

const today = () => format(new Date(), "yyyy-MM-dd");

// The value after the date is picked: with a time it keeps the time (midnight when there is none yet).
export const withDate = (date: string, time: string, enableTime: boolean) =>
  enableTime ? `${date}T${time ? `${time}:00` : "00:00:00"}` : date;

// The value after the time is typed: with a date it keeps the date (today when there is none yet).
export const withTime = (time: string, date: string, enableDate: boolean) =>
  enableDate ? `${date || today()}T${time}:00` : time;

const DateTimeInput = createComponentImplementation(
  DateTimeInputApi,
  ({ props, accessibilityRef, validationErrorsRef }) => {
    const labelId = useId();
    const [open, setOpen] = useState(false);
    const enableTime = props.enableTime ?? false;
    const enableDate = props.enableDate ?? !enableTime;
    const raw = typeof props.value === "string" ? props.value : "";
    const min = typeof props.min === "string" ? props.min : "";
    const max = typeof props.max === "string" ? props.max : "";
    const date = part(raw, "date");
    const time = part(raw, "time");
    const picked = toDate(date);
    const before = toDate(part(min, "date"));
    const after = toDate(part(max, "date"));
    const year = new Date().getFullYear();

    const setDate = (next: string) => props.setValue?.(withDate(next, time, enableTime));
    const setTime = (next: string) => props.setValue?.(withTime(next, date, enableDate));

    return (
      <div className="flex flex-col gap-2" style={weightStyle(props.weight)}>
        {props.label ? (
          <span id={labelId} className="text-sm font-medium">
            {props.label}
          </span>
        ) : null}
        <div
          role="group"
          aria-labelledby={props.label ? labelId : undefined}
          className="flex gap-2"
        >
          {enableDate ? (
            <Popover open={open} onOpenChange={setOpen}>
              <PopoverTrigger
                render={
                  <Button
                    ref={accessibilityRef as never}
                    variant="outline"
                    aria-invalid={props.isValid === false || undefined}
                    className={cn(
                      "min-w-0 flex-1 justify-start font-normal max-md:h-11",
                      !picked && "text-muted-foreground",
                    )}
                  />
                }
              >
                <CalendarIcon aria-hidden data-icon="inline-start" />
                <span className="truncate">{picked ? format(picked, "PPP") : "Pick a date"}</span>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-auto p-0">
                <Calendar
                  mode="single"
                  captionLayout="dropdown"
                  startMonth={before ?? new Date(year - 100, 0)}
                  endMonth={after ?? new Date(year + 10, 11)}
                  selected={picked}
                  defaultMonth={picked}
                  disabled={[...(before ? [{ before }] : []), ...(after ? [{ after }] : [])]}
                  onSelect={(next) => {
                    if (!next) return;
                    setDate(format(next, "yyyy-MM-dd"));
                    setOpen(false);
                  }}
                />
              </PopoverContent>
            </Popover>
          ) : null}
          {enableTime ? (
            <Input
              type="time"
              aria-label={enableDate ? "Time" : undefined}
              aria-labelledby={enableDate ? undefined : labelId}
              ref={enableDate ? undefined : accessibilityRef}
              aria-invalid={props.isValid === false || undefined}
              min={part(min, "time") || undefined}
              max={part(max, "time") || undefined}
              value={time}
              onChange={(event) => event.target.value && setTime(event.target.value)}
              className={cn(
                "w-auto min-w-0 flex-1 appearance-none max-md:h-11 [&::-webkit-calendar-picker-indicator]:hidden",
                enableDate && "max-w-32 flex-none",
              )}
            />
          ) : null}
        </div>
        <Errors errors={props.validationErrors} errorsRef={validationErrorsRef} />
      </div>
    );
  },
);

const TabsView = createComponentImplementation(TabsApi, ({ props, buildChild }) => {
  const tabs = (props.tabs ?? []) as { title: string; child: ChildRef }[];
  const [active, setActive] = useState(0);
  const index = active < tabs.length ? active : 0;
  return (
    <Tabs
      value={String(index)}
      onValueChange={(next) => setActive(Number(next))}
      style={weightStyle(props.weight)}
    >
      <TabsList variant="line" aria-label={props.accessibility?.label}>
        {tabs.map((tab, i) => (
          // oxlint-disable-next-line react/no-array-index-key -- a tab is its position; titles can repeat
          <TabsTrigger key={i} value={String(i)}>
            {tab.title}
          </TabsTrigger>
        ))}
      </TabsList>
      {tabs.map((tab, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- a tab is its position; titles can repeat
        <TabsContent key={i} value={String(i)}>
          {i === index ? buildRef(buildChild, tab.child) : null}
        </TabsContent>
      ))}
    </Tabs>
  );
});

// The first Text under a node, found by walking the node tree; it names a dialog that has no label.
export const firstText = (node: Node, depth = 0): string | undefined => {
  const props = getValue(node.props) as Record<string, unknown>;
  if (node.type === "Text") {
    // A Text keeps its text as a signal of the bound value.
    const text = getValue(props.text as Parameters<typeof getValue>[0]);
    if (typeof text === "string" && text) return text;
  }
  if (depth >= 8) return undefined;
  const kids = [
    props.child,
    props.content,
    ...(Array.isArray(props.children) ? props.children : []),
  ];
  for (const kid of kids) {
    const text = isNode(kid) ? firstText(kid, depth + 1) : undefined;
    if (text) return text;
  }
  return undefined;
};

function ModalNode({ node, buildChild }: NodeViewProps) {
  const [open, setOpen] = useState(false);
  const running = useContext(RunningContext);
  const { trigger, content, accessibility, weight } = useSignalValue(node.props) as {
    trigger?: unknown;
    content?: unknown;
    accessibility?: { label?: string; description?: string };
    weight?: number;
  };
  const heading = useSignalValue(
    useMemo(() => computed(() => (isNode(content) ? firstText(content) : undefined)), [content]),
  );
  const title = accessibility?.label ?? heading ?? "Dialog";
  return (
    <>
      {/* The trigger only opens the dialog: a Button there must not also send its action to the agent. */}
      <div
        className="inline-block"
        style={weightStyle(weight)}
        onClickCapture={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
      >
        {isNode(trigger) ? buildChild(trigger) : null}
      </div>
      {/* The dialog is portalled out of the surface, so its content gets the surface's theme again, and
          the surface's rules: it is out of reach while a run is going, and a Button that sends closes it. */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="a2ui-themed">
          <DialogHeader className="sr-only">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{accessibility?.description ?? title}</DialogDescription>
          </DialogHeader>
          {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- it only watches clicks that bubble up from a Button */}
          <div
            inert={running}
            onClick={(event) => {
              if ((event.target as Element).closest("a2ui-basic-button")) setOpen(false);
            }}
          >
            {isNode(content) ? buildChild(content) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

const ModalView: ReactComponentImplementation = {
  ...createComponentImplementation(ModalApi, () => null),
  view: ModalNode,
};

export const shadcnComponents = [
  CardView,
  CheckBox,
  Slide,
  ChoicePicker,
  DateTimeInput,
  TabsView,
  ModalView,
];
