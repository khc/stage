import { ChevronRight, ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { useState, type ReactNode } from "react";

import { CopyButton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const isContainer = (value: unknown): value is object =>
  typeof value === "object" && value !== null;

const hasNestedContainers = (value: unknown): boolean => {
  if (!isContainer(value)) return false;
  return Object.values(value).some((item) => isContainer(item) && Object.keys(item).length > 0);
};

function Primitive({ value }: { value: unknown }) {
  if (typeof value === "string")
    return (
      <span className="break-words whitespace-pre-wrap text-emerald-700 dark:text-emerald-400">
        &quot;{value}&quot;
      </span>
    );
  if (typeof value === "number")
    return <span className="text-sky-700 dark:text-sky-400">{value}</span>;
  if (typeof value === "boolean")
    return <span className="text-violet-700 dark:text-violet-400">{String(value)}</span>;
  return <span className="text-muted-foreground italic">null</span>;
}

const Key = ({ name }: { name: string }) => (
  <>
    <span className="text-primary">&quot;{name}&quot;</span>
    <span className="text-muted-foreground">: </span>
  </>
);

function Node({
  name,
  value,
  comma,
  defaultOpen,
}: {
  name?: string;
  value: unknown;
  comma: boolean;
  defaultOpen: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const trailing = comma ? <span className="text-muted-foreground">,</span> : null;
  if (!isContainer(value))
    return (
      <div>
        {name != null && <Key name={name} />}
        <Primitive value={value} />
        {trailing}
      </div>
    );
  const isArray = Array.isArray(value);
  const entries: [string | undefined, unknown][] = isArray
    ? value.map((item) => [undefined, item])
    : Object.entries(value);
  const [opener, closer] = isArray ? ["[", "]"] : ["{", "}"];
  if (!entries.length)
    return (
      <div>
        {name != null && <Key name={name} />}
        {opener}
        {closer}
        {trailing}
      </div>
    );
  const unit = isArray
    ? entries.length === 1
      ? "item"
      : "items"
    : entries.length === 1
      ? "key"
      : "keys";
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        className="-ml-4 inline-flex items-center rounded text-left hover:bg-muted"
        onClick={() => setOpen(!open)}
      >
        <ChevronRight
          className={cn(
            "mr-1 size-3 text-muted-foreground transition-transform",
            open && "rotate-90",
          )}
        />
        {name != null && <Key name={name} />}
        <span>{opener}</span>
        {!open && (
          <span className="text-muted-foreground">
            {" "}
            {entries.length} {unit} {closer}
            {comma && ","}
          </span>
        )}
      </button>
      {open && (
        <>
          <div className="ml-1 border-l border-border pl-3">
            {entries.map(([key, item], i) => (
              <Node
                key={key ?? i}
                name={key}
                value={item}
                comma={i < entries.length - 1}
                defaultOpen={defaultOpen}
              />
            ))}
          </div>
          <div>
            {closer}
            {trailing}
          </div>
        </>
      )}
    </div>
  );
}

// Renders parsed JSON as a collapsible, syntax-coloured tree, with optional copy & expand/collapse controls.
export function JsonView({
  value,
  className,
  toolbar = false,
  showCopy = true,
}: {
  value: unknown;
  className?: string;
  toolbar?: boolean;
  showCopy?: boolean;
}): ReactNode {
  const [expanded, setExpanded] = useState(true);
  const [resetKey, setResetKey] = useState(0);
  const nested = toolbar && hasNestedContainers(value);
  const showToolbar = toolbar && (nested || showCopy);
  const serialized = showToolbar && showCopy ? (JSON.stringify(value, null, 2) ?? "null") : "";
  return (
    <div className={cn("relative min-w-0", className)}>
      {showToolbar && (
        <div className="mb-1 flex items-center justify-end gap-1">
          {nested && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="max-md:size-9"
              title={expanded ? "Collapse all" : "Expand all"}
              aria-label={expanded ? "Collapse all" : "Expand all"}
              onClick={() => {
                setExpanded((prev) => !prev);
                setResetKey((n) => n + 1);
              }}
            >
              {expanded ? <ChevronsDownUp /> : <ChevronsUpDown />}
            </Button>
          )}
          {showCopy && <CopyButton value={serialized} label="Copy JSON" />}
        </div>
      )}
      <div className="min-w-0 pl-4 font-mono text-xs leading-relaxed">
        <Node key={resetKey} value={value} comma={false} defaultOpen={expanded} />
      </div>
    </div>
  );
}
