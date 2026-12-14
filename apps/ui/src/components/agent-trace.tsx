import { Markdown } from "@stage/ui/blocks/markdown";
import { Overline } from "@stage/ui/blocks/states";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
} from "@stage/ui/components/code-block";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@stage/ui/components/trace";
import { ArrowUpRight, Brain, Check, CircleAlert, Globe, Workflow, Wrench } from "lucide-react";
import { useState, type ReactNode } from "react";

import { parseJsonObject } from "@/lib/api";
import { toolError, webSources } from "@/lib/tool-result";

// The agent-step rows of a turn (Reasoning, Tool), built on Trace so each step has one shape.
export { Trace };

export function JsonCode({ value }: { value: unknown }) {
  const text = typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? "null");
  return (
    <CodeBlock size="sm">
      <CodeBlockActions>
        <CodeBlockCopyButton value={text} />
      </CodeBlockActions>
      <CodeBlockContent wrap className="max-h-64">
        {text}
      </CodeBlockContent>
    </CodeBlock>
  );
}

// What a failed step shows: the error text.
function ErrorCode({ text }: { text: string }) {
  return (
    <CodeBlock size="sm" variant="destructive">
      <CodeBlockContent wrap className="max-h-64">
        {text}
      </CodeBlockContent>
    </CodeBlock>
  );
}

export function WorkingLine({ label = "Working" }: { label?: string }) {
  return (
    <TraceLine status="running">
      <TraceTitle>{label}</TraceTitle>
    </TraceLine>
  );
}

export function ReasoningTrace({
  text,
  running = false,
  defaultOpen,
}: {
  text: string;
  running?: boolean;
  defaultOpen?: boolean;
}) {
  // Open while it runs; once the person opens or closes it, that choice stays.
  const [open, setOpen] = useState<boolean>();
  const line = (
    <TraceLine status={running ? "running" : undefined}>
      <TraceIcon>
        <Brain />
      </TraceIcon>
      <TraceTitle>{running ? "Thinking" : "Thought"}</TraceTitle>
    </TraceLine>
  );
  if (!text.trim()) return line;
  return (
    <TraceCollapsible open={open ?? (running || !!defaultOpen)} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="whitespace-pre-wrap">{text}</TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

const isEmptyObject = (value: unknown) =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.keys(value).length === 0;

export function ToolTrace({
  name,
  args,
  response,
  pending = false,
  interrupted = false,
  defaultOpen,
  icon,
  label,
  description,
}: {
  name: string;
  args?: unknown;
  response?: unknown;
  pending?: boolean;
  // The call never got a result: its turn ended first.
  interrupted?: boolean;
  defaultOpen?: boolean;
  icon?: ReactNode;
  label?: string;
  description?: string;
}) {
  const error = toolError(response);
  const stopped = error !== undefined || interrupted;
  const outcome = error !== undefined ? "failed" : "did not finish";
  const showArgs = args !== undefined && !isEmptyObject(args);
  const hasBody = showArgs || response !== undefined;
  const note = description ?? (!hasBody && isEmptyObject(args) ? "No arguments" : undefined);
  const title = stopped
    ? label
      ? `${label} (${outcome})`
      : error !== undefined
        ? `Failed ${name}`
        : `${name} did not finish`
    : (label ?? `${pending ? "Calling" : "Called"} ${name}`);
  const line = (
    <TraceLine status={stopped ? "error" : pending ? "running" : undefined}>
      <TraceIcon>
        {stopped ? <CircleAlert /> : (icon ?? (response !== undefined ? <Check /> : <Wrench />))}
      </TraceIcon>
      <TraceTitle>{title}</TraceTitle>
      {note && <TraceDescription>{note}</TraceDescription>}
    </TraceLine>
  );
  if (!hasBody) return line;
  return (
    <TraceCollapsible defaultOpen={defaultOpen}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="flex flex-col gap-2">
        {error !== undefined && <ErrorCode text={error} />}
        {showArgs && <JsonCode value={args} />}
        {error === undefined && response !== undefined && <JsonCode value={response} />}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

// A `search_web` call: the sources it found, as a list of links.
export function SearchTrace({
  query,
  response,
  pending = false,
  interrupted = false,
  defaultOpen,
}: {
  query?: string;
  response?: unknown;
  pending?: boolean;
  // The search never got a result: its turn ended first.
  interrupted?: boolean;
  defaultOpen?: boolean;
}) {
  const error = toolError(response);
  if (error !== undefined || interrupted) {
    const line = (
      <TraceLine status="error">
        <TraceIcon>
          <CircleAlert />
        </TraceIcon>
        <TraceTitle>
          {error !== undefined ? "Failed to search the web" : "Web search did not finish"}
        </TraceTitle>
      </TraceLine>
    );
    if (error === undefined) return line;
    return (
      <TraceCollapsible defaultOpen={defaultOpen}>
        <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <ErrorCode text={error} />
        </TraceCollapsibleContent>
      </TraceCollapsible>
    );
  }
  if (pending) {
    return (
      <TraceLine status="running">
        <TraceIcon>
          <Globe />
        </TraceIcon>
        <TraceTitle>Searching the web</TraceTitle>
      </TraceLine>
    );
  }
  const sources = webSources(response);
  const line = (
    <TraceLine>
      <TraceIcon>
        <Globe />
      </TraceIcon>
      <TraceTitle>{query ? `Searched the web for “${query}”` : "Searched the web"}</TraceTitle>
      <TraceDescription>
        {sources.length} {sources.length === 1 ? "source" : "sources"}
      </TraceDescription>
    </TraceLine>
  );
  if (!sources.length) return line;
  return (
    <TraceCollapsible defaultOpen={defaultOpen}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <Trace>
          {sources.map((source) => (
            <a key={source.url} href={source.url} target="_blank" rel="noreferrer">
              <TraceLine>
                <TraceIcon>
                  <Globe />
                </TraceIcon>
                <TraceTitle>
                  {source.title}
                  <span className="sr-only"> (opens in a new tab)</span>
                </TraceTitle>
                <TraceDescription>{source.host}</TraceDescription>
                <TraceIcon>
                  <ArrowUpRight />
                </TraceIcon>
              </TraceLine>
            </a>
          ))}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

// A value that arrives as the text of a JSON object (a tool or agent reply) is read as that object.
const unwrap = (value: unknown) =>
  typeof value === "string" ? (parseJsonObject(value) ?? value) : value;

// The one string a request or result carries, if it is just that: `"text"` or `{ key: "text" }`.
const plainText = (value: unknown): string | undefined => {
  if (typeof value === "string") return value;
  if (typeof value !== "object" || value === null) return undefined;
  const values = Object.values(value);
  return values.length === 1 && typeof values[0] === "string" ? values[0] : undefined;
};

// What an agent was given or answered: its one text as Markdown or as written, anything else as JSON.
export function AgentValue({ value, markdown }: { value: unknown; markdown?: boolean }) {
  const shown = unwrap(value);
  const text = plainText(shown);
  if (text === undefined) return <JsonCode value={shown} />;
  return markdown ? (
    <Markdown className="text-sm">{text}</Markdown>
  ) : (
    <p className="text-sm whitespace-pre-wrap">{text}</p>
  );
}

function Section({
  label,
  value,
  markdown,
}: {
  label: string;
  value: unknown;
  markdown?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Overline>{label}</Overline>
      <AgentValue value={value} markdown={markdown} />
    </div>
  );
}

// An agent handed work to another agent: the line is the run, and it opens to what it was asked and found.
export function SubagentTrace({
  job,
  agent,
  args,
  response,
  pending = false,
  interrupted = false,
  children,
}: {
  job: string;
  agent: string;
  args?: unknown;
  response?: unknown;
  pending?: boolean;
  // The delegation never got a result: its turn ended first.
  interrupted?: boolean;
  // What the sub-agent did, shown above the request and the result; a step that has it starts open.
  children?: ReactNode;
}) {
  const error = toolError(response);
  const stopped = error !== undefined || interrupted;
  const line = (
    <TraceLine status={stopped ? "error" : pending ? "running" : undefined}>
      <TraceIcon>{stopped ? <CircleAlert /> : pending ? <Workflow /> : <Check />}</TraceIcon>
      <TraceTitle>
        {stopped
          ? `Delegation to ${agent} ${error !== undefined ? "failed" : "did not finish"}`
          : `${pending ? "Delegating to" : "Delegated to"} ${agent}`}
      </TraceTitle>
      <TraceDescription>{job}</TraceDescription>
    </TraceLine>
  );
  if (args === undefined && response === undefined && !children) return line;
  return (
    <TraceCollapsible defaultOpen={!!children}>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="flex flex-col gap-3">
        {children && (
          <div className="flex flex-col gap-1.5">
            <Overline>Work</Overline>
            {children}
          </div>
        )}
        {args !== undefined && <Section label="Request" value={args} />}
        {error !== undefined && <ErrorCode text={error} />}
        {error === undefined && response !== undefined && (
          <Section label="Result" value={response} markdown />
        )}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}
