import { ConfirmDelete } from "@stage/ui/blocks/confirm-delete";
import { JsonView } from "@stage/ui/blocks/json-view";
import { Markdown } from "@stage/ui/blocks/markdown";
import { PaneSectionHeader } from "@stage/ui/blocks/pane";
import { CopyButton, Empty, ErrorBox, IdBadge, Loading, Overline } from "@stage/ui/blocks/states";
import { Badge } from "@stage/ui/components/badge";
import { Bubble, BubbleContent } from "@stage/ui/components/bubble";
import { Button } from "@stage/ui/components/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@stage/ui/components/input-group";
import { Kbd } from "@stage/ui/components/kbd";
import {
  Message,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from "@stage/ui/components/message";
import { Spinner } from "@stage/ui/components/spinner";
import { cn } from "@stage/ui/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUp,
  Box,
  CheckCircle2,
  CircleAlert,
  CircleStop,
  Clock3,
  Cpu,
  FileText,
  Terminal,
  Upload,
  Workflow,
  Zap,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { ReasoningTrace, ToolTrace, Trace } from "@/components/agent-trace";
import { ModelChoicePickers, useModelChoice } from "@/features/models/model-choice";
import {
  api,
  formatBytes,
  formatTime,
  lastOutput,
  parseJsonObject,
  quickServiceName,
  streamMessages,
  withEvent,
  type AgentInfo,
  type DocumentSummary,
  type JsonSchema,
  type ModelRef,
  type RunState,
  type Session,
  type SessionEvent,
  type SessionSummary,
} from "@/lib/api";
import { modelKey, type ModelOption } from "@/lib/models";
import { effortLabel } from "@/lib/reasoning-effort";

// Keeps the cached session in step with the live message stream.
export function useSessionStream(taskId: string, sessionId: string | null) {
  const client = useQueryClient();
  useEffect(() => {
    if (!sessionId) return;
    return streamMessages(taskId, sessionId, (event) =>
      client.setQueryData<Session>(
        ["session", taskId, sessionId],
        (old) => old && withEvent(old, event),
      ),
    );
  }, [client, taskId, sessionId]);
}

function Preview({ children, wrap = true }: { children: ReactNode; wrap?: boolean }) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-lg border bg-muted/40 p-3 text-sm",
        wrap && "break-words whitespace-pre-wrap",
      )}
    >
      {children}
    </div>
  );
}

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;

// Formats a structured JSON session name (e.g. `{"systemId":"...","language":"pl"}`) into a compact
// human-scannable summary while keeping plain-text names untouched.
export function sessionHeading(name?: string): string | undefined {
  if (!name) return undefined;
  const parsed = parseJsonObject(name);
  if (!parsed) return name;
  const entries = Object.entries(parsed).filter(
    ([, value]) =>
      value !== undefined && value !== null && !(typeof value === "string" && value.trim() === ""),
  );
  if (!entries.length) return name;
  const parts = entries.slice(0, 3).map(([key, value]) => {
    const raw =
      typeof value === "string"
        ? UUID_LIKE.test(value)
          ? `${value.slice(0, 8)}…`
          : value.length > 24
            ? `${value.slice(0, 24)}…`
            : value
        : typeof value === "number" || typeof value === "boolean"
          ? String(value)
          : Array.isArray(value)
            ? `[${value.length}]`
            : "{…}";
    return `${key}: ${raw}`;
  });
  return entries.length > 3 ? `${parts.join(" · ")} · +${entries.length - 3}` : parts.join(" · ");
}

const runBadge = {
  running: { label: "Running", variant: "secondary" },
  succeeded: { label: "Succeeded", variant: "success" },
  failed: { label: "Failed", variant: "destructive" },
} as const;

export function RunBadge({ run }: { run?: RunState }) {
  if (!run) return null;
  const { label, variant } = runBadge[run.status];
  return (
    <Badge variant={variant} title={run.error}>
      {run.status === "running" && <Spinner />}
      {run.status === "succeeded" && <CheckCircle2 aria-hidden />}
      {run.status === "failed" && <CircleAlert aria-hidden />}
      {label}
    </Badge>
  );
}

// The kill switch of a run in progress: it is recorded as stopped at once and the agent aborts within seconds.
export function StopRun({
  taskId,
  sessionId,
  run,
}: {
  taskId: string;
  sessionId: string;
  run?: RunState;
}) {
  const client = useQueryClient();
  const stop = useMutation({
    mutationFn: () => api.stopRun(taskId, sessionId),
    // Also after a 409: the run had already ended, and the refetch shows how.
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["session", taskId, sessionId] });
      void client.invalidateQueries({ queryKey: ["sessions", taskId] });
    },
    onSuccess: () => toast.success("Run stopped"),
    onError: (err) => toast.error(err.message),
  });
  if (run?.status !== "running") return null;
  return (
    <Button
      variant="outline"
      size="sm"
      className="text-destructive"
      disabled={stop.isPending}
      onClick={() => stop.mutate()}
    >
      {stop.isPending ? <Spinner /> : <CircleStop />}
      Stop
    </Button>
  );
}

// Where a run was hosted: a quick run on the job's service, a workflow run as the job itself.
export function RunHostBadge({
  run,
  jobName,
  label,
}: {
  run?: RunState;
  jobName?: string;
  label?: string;
}) {
  if (!run?.mode || !jobName) return null;
  const quick = run.mode === "quick";
  const host = quick ? quickServiceName(jobName) : jobName;
  return (
    <IdBadge
      variant="warm"
      icon={quick ? <Zap /> : <Box />}
      label={label ?? host}
      systemId={host}
      title={quick ? "Quick run on the agent service" : "Workflow run as a Cloud Run job"}
    />
  );
}

// The model a session runs on, with its reasoning effort; nothing for a session without one.
export function SessionModelBadge({
  model,
  options,
}: {
  model?: ModelRef;
  options: ModelOption[];
}) {
  if (!model) return null;
  const name =
    options.find((option) => modelKey(option.ref) === modelKey(model))?.label ?? model.model;
  const effort = model.reasoningEffort && effortLabel(model.reasoningEffort);
  return (
    <IdBadge
      icon={<Cpu />}
      label={effort ? `${name} · ${effort}` : name}
      systemId={model.model}
      title="The model this session runs on, with its reasoning effort"
    />
  );
}

export function SessionStatsBar({
  taskId,
  sessionId,
  events,
}: {
  taskId: string;
  sessionId: string;
  events: number;
}) {
  // The event count in the key refetches the totals as live events arrive.
  const stats = useQuery({
    queryKey: ["session-stats", taskId, sessionId, events],
    queryFn: () => api.stats(taskId, sessionId),
    placeholderData: (previous) => previous,
  });
  if (!stats.data) return null;
  const { tokens, llmCalls } = stats.data;
  const items: [string, number][] = [
    ["Total tokens", tokens.total],
    ["Prompt", tokens.prompt],
    ["Output", tokens.candidates],
    ["Thinking", tokens.thoughts],
    ["Model calls", llmCalls],
  ];
  return (
    <dl
      className="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-3"
      aria-label="Token usage"
    >
      {items.map(([label, value]) => (
        <div key={label} className="rounded-xl border bg-muted/30 px-3 py-2.5">
          <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
          <dd className="text-xl font-medium tabular-nums">{value.toLocaleString()}</dd>
        </div>
      ))}
    </dl>
  );
}

export function DeleteSession({
  taskId,
  sessionId,
  onDeleted,
  variant = "ghost",
  size = "icon-sm",
}: {
  taskId: string;
  sessionId: string;
  onDeleted: () => void;
  variant?: "ghost" | "outline";
  size?: "icon" | "icon-xs" | "icon-sm";
}) {
  const client = useQueryClient();
  return (
    <ConfirmDelete
      variant={variant}
      size={size}
      label="Delete session"
      question="Delete this session?"
      remove={() => api.deleteSession(taskId, sessionId)}
      onDeleted={() => {
        onDeleted();
        client.removeQueries({ queryKey: ["session", taskId, sessionId] });
        void client.invalidateQueries({ queryKey: ["sessions", taskId] });
        // The task list carries each task's session count.
        void client.invalidateQueries({ queryKey: ["tasks"] });
      }}
    />
  );
}

export const sessionRefetchInterval = (
  session: Pick<Session, "run" | "events"> | undefined,
  awaitingRun: boolean,
): number | false => {
  if (session?.run?.status === "running") return 5000;
  if (awaitingRun && !session?.run) return 2000;
  return false;
};

export const freeTextInputHint = (schema?: JsonSchema): string | undefined =>
  schema?.type !== undefined && schema.type !== "string"
    ? "This agent expects structured input. Use Run task instead."
    : undefined;

// Compact footer banner for agents that reject free-text messages (or tasks without a job).
export function StructuredInputNotice({ message }: { message: string }) {
  return (
    <div
      role="status"
      className="-mx-6 flex shrink-0 items-center gap-2 border-t bg-muted/30 px-6 py-3 text-xs text-muted-foreground"
    >
      <Workflow className="size-3.5 shrink-0" aria-hidden />
      <span>{message}</span>
    </div>
  );
}

export function SessionComposer({
  taskId,
  sessionId,
  running = false,
  disabled = false,
  disabledReason,
  sessionModel,
  defaultModel,
  onStarted,
}: {
  taskId: string;
  sessionId?: string;
  // The model last chosen in the session; the pickers start on it, else on the task's default.
  sessionModel?: ModelRef;
  defaultModel?: ModelRef;
  running?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onStarted?: (sessionId: string) => void;
}) {
  const client = useQueryClient();
  const textareaId = useId();
  const [message, setMessage] = useState("");
  // A pick belongs to the session it was made in, or to the task's next new session.
  const choice = useModelChoice(sessionId ?? taskId, [sessionModel, defaultModel]);
  const model = choice.ref;
  const send = useMutation({
    mutationFn: () =>
      sessionId
        ? api.resume(taskId, sessionId, message.trim(), model)
        : api.startSession(taskId, message.trim(), model),
    onSuccess: (result) => {
      setMessage("");
      if (sessionId) {
        void client.invalidateQueries({ queryKey: ["session", taskId, sessionId] });
      } else {
        void client.invalidateQueries({ queryKey: ["sessions", taskId] });
        if (result.sessionId) onStarted?.(result.sessionId);
      }
    },
  });
  const blocked = running || disabled;
  const canSend = !!message.trim() && !send.isPending && !blocked;
  const blockedMessage = running
    ? "The agent is still running. You can reply when it finishes."
    : disabledReason;
  return (
    <form
      className="-mx-6 flex shrink-0 flex-col gap-1 border-t px-6 pt-3 pb-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) send.mutate();
      }}
    >
      <InputGroup className="rounded-3xl bg-card shadow-sm">
        <InputGroupTextarea
          id={textareaId}
          name="message"
          className="max-h-40 min-h-0 resize-none p-3"
          aria-label={
            sessionId ? "Message to continue the session" : "Message to start a new session"
          }
          rows={2}
          value={message}
          disabled={blocked || send.isPending}
          maxLength={10_000}
          placeholder="Message the agent…"
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }}
        />
        <InputGroupAddon align="block-end">
          <ModelChoicePickers
            choice={choice}
            // A session that exists already has messages.
            hasHistory={!!sessionId}
            disabled={blocked || send.isPending}
          />
          <InputGroupButton
            type="submit"
            size="icon-sm"
            variant="default"
            className="ml-auto rounded-full"
            aria-label="Send message"
            disabled={!canSend}
          >
            {send.isPending ? <Spinner /> : <ArrowUp />}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      {send.isError ? (
        <p className="text-xs text-destructive" role="alert">
          {send.error.message}
        </p>
      ) : send.isSuccess ? (
        <p className="text-xs text-muted-foreground" role="status">
          Sent. New events appear when the agent responds.
        </p>
      ) : blockedMessage ? (
        <p className="text-xs text-muted-foreground" role="status">
          {blockedMessage}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          <Kbd>Enter</Kbd> to send · <Kbd>Shift</Kbd> <Kbd>Enter</Kbd> for a new line
        </p>
      )}
    </form>
  );
}

// The saved prompt: a JSON object is shown as a tree, anything else as text.
export function PromptPreview({ text, showCopy = true }: { text: string; showCopy?: boolean }) {
  const value = parseJsonObject(text);
  return value ? (
    <Preview wrap={false}>
      <JsonView value={value} toolbar showCopy={showCopy} />
    </Preview>
  ) : (
    <Preview>{text}</Preview>
  );
}

const isMarkdown = (schema?: JsonSchema) => /markdown/i.test(schema?.description ?? "");

// An agent that declares its output a plain string (and not Markdown) is shown as written. Any
// other agent text that is not a JSON object, such as a chat reply that skips the output schema,
// is Markdown: models write it that way.
const isPlainText = (schema?: JsonSchema) => schema?.type === "string" && !isMarkdown(schema);

export function OutputText({
  text,
  schema,
  showFieldCopy = true,
}: {
  text: string;
  schema?: JsonSchema;
  showFieldCopy?: boolean;
}) {
  const fields = parseJsonObject(text);
  if (!fields)
    return isPlainText(schema) ? (
      <Preview>{text}</Preview>
    ) : (
      <Preview wrap={false}>
        <Markdown>{text}</Markdown>
      </Preview>
    );
  const entries = Object.entries(fields);
  return (
    <dl className="flex min-w-0 flex-col gap-3">
      {entries.map(([key, value]) => (
        <div key={key} className="flex min-w-0 flex-col gap-1">
          <dt>
            <Overline>{key}</Overline>
          </dt>
          <dd className="min-w-0">
            {typeof value === "string" && isMarkdown(schema?.properties?.[key]) ? (
              <Preview wrap={false}>
                <Markdown>{value}</Markdown>
              </Preview>
            ) : typeof value === "object" && value !== null ? (
              <Preview wrap={false}>
                <JsonView value={value} toolbar showCopy={showFieldCopy || entries.length > 1} />
              </Preview>
            ) : (
              <Preview>{typeof value === "string" ? value : JSON.stringify(value)}</Preview>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

// The agents of a job image, which tell how their output is laid out (for example which
// fields are Markdown).
export const useJobAgents = (jobName?: string) =>
  useQuery({
    queryKey: ["agents", jobName],
    queryFn: () => api.agents(jobName!),
    enabled: !!jobName,
    retry: false,
  });

export function LastOutput({
  taskId,
  latest,
  loading,
  onOpen,
  jobName,
  agentName,
}: {
  taskId: string;
  jobName?: string;
  agentName?: string;
  latest?: SessionSummary;
  loading: boolean;
  onOpen: (sessionId: string) => void;
}) {
  const sessionId = latest?.id ?? null;
  const agents = useJobAgents(jobName);
  const session = useQuery({
    queryKey: ["session", taskId, sessionId],
    queryFn: () => api.session(taskId, sessionId!),
    enabled: !!sessionId,
  });
  useSessionStream(taskId, sessionId);
  if (loading || (sessionId && session.isPending)) return <Loading label="Loading output…" />;
  if (!latest)
    return (
      <Empty icon={<Terminal />} title="No output yet">
        Run this task to create a session. Its last answer appears here.
      </Empty>
    );
  if (session.isError)
    return <ErrorBox error={session.error} retry={() => void session.refetch()} />;
  const output = lastOutput(session.data!.events);
  // A task that names no agent runs the job's default one, which is the author of its events.
  const agent = agents.data?.agents.find(
    (candidate) => candidate.name === (agentName ?? output?.author),
  );
  const prettyOutput = output
    ? (() => {
        const parsed = parseJsonObject(output.text);
        return parsed ? JSON.stringify(parsed, null, 2) : output.text;
      })()
    : undefined;
  return (
    <>
      <PaneSectionHeader
        title="Last output"
        description={
          output ? (
            <span className="flex items-center gap-1.5">
              <Clock3 className="size-3 shrink-0" />
              <span>{formatTime(output.timestamp ?? latest.lastUpdateTime)}</span>
              <span>·</span>
              <code className="font-mono">{latest.id.slice(0, 8)}</code>
            </span>
          ) : (
            "The latest answer produced by this task."
          )
        }
        action={
          <>
            {prettyOutput && <CopyButton value={prettyOutput} label="Copy output" />}
            <Button variant="link" size="sm" onClick={() => onOpen(latest.id)}>
              View session
              <ArrowRight />
            </Button>
          </>
        }
      />
      {output ? (
        <OutputText text={output.text} schema={agent?.outputSchema} showFieldCopy={false} />
      ) : (
        <Empty icon={<Terminal />} title="No answer yet">
          The latest session has not produced a text answer. It may still be running.
        </Empty>
      )}
    </>
  );
}

export function TaskDocuments({
  taskId,
  query,
}: {
  taskId: string;
  query: {
    isPending: boolean;
    isError: boolean;
    error: Error | null;
    data?: { documents: DocumentSummary[] };
    refetch: () => unknown;
  };
}) {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const refresh = () => client.invalidateQueries({ queryKey: ["documents", taskId] });
  const upload = useMutation({
    mutationFn: (file: File) => api.uploadDocument(taskId, file),
    onSuccess: refresh,
  });
  const uploadButton = (
    <Button
      variant="outline"
      size="sm"
      disabled={upload.isPending}
      onClick={() => input.current?.click()}
    >
      {upload.isPending ? <Spinner /> : <Upload />}
      Upload
    </Button>
  );
  return (
    <>
      <PaneSectionHeader
        title="Documents"
        description="Uploaded files are extracted to text and attached to this task."
        action={uploadButton}
      />
      <input
        ref={input}
        type="file"
        hidden
        aria-label="Choose a document"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) upload.mutate(file);
        }}
      />
      {upload.isError && <ErrorBox error={upload.error} />}
      {query.isPending ? (
        <Loading label="Loading documents…" />
      ) : query.isError ? (
        <ErrorBox error={query.error} retry={() => void query.refetch()} />
      ) : !query.data?.documents.length ? (
        <Empty icon={<FileText />} title="No documents yet" action={uploadButton}>
          Upload a file to make its extracted content available to this task.
        </Empty>
      ) : (
        <div className="flex flex-col gap-3">
          {query.data.documents.map((doc) => (
            <div key={doc.documentId} className="flex items-center gap-3 rounded-lg border p-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary [&_svg]:size-4">
                <FileText />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block truncate text-sm">{doc.filename}</strong>
                <small className="block truncate text-muted-foreground">
                  {doc.size === undefined
                    ? doc.contentType
                    : `${doc.contentType} · ${formatBytes(doc.size)}`}
                </small>
              </span>
              <ConfirmDelete
                label="Remove document"
                question="Remove this document?"
                remove={() => api.deleteDocument(taskId, doc.documentId)}
                onDeleted={() => void refresh()}
              />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export type PairedSessionEvent = {
  event: SessionEvent;
  index: number;
  responses?: Record<number, unknown>;
  rawEvent: unknown;
};

// Pairs an event of tool calls with the immediately following tool-response event so each call and
// its result appear as one collapsible trace step instead of two separate message blocks.
export function pairSessionEvents(events: SessionEvent[]): PairedSessionEvent[] {
  const paired: PairedSessionEvent[] = [];
  for (let i = 0; i < events.length; i++) {
    const current = events[i]!;
    const currentParts = current.content?.parts ?? [];
    const hasCalls = currentParts.some((part) => part.functionCall);
    const hasOnlyCallsOrThoughts =
      hasCalls &&
      !current.errorMessage &&
      currentParts.every((part) => !part.functionResponse && (part.functionCall || part.thought));
    const next = events[i + 1];
    const nextParts = next?.content?.parts ?? [];
    const nextIsResponsesOnly =
      !!next &&
      !next.errorMessage &&
      nextParts.length > 0 &&
      nextParts.every((part) => !!part.functionResponse && !part.functionCall && part.text == null);

    if (hasOnlyCallsOrThoughts && nextIsResponsesOnly) {
      const remaining = nextParts.map((part) => part.functionResponse!);
      const responses: Record<number, unknown> = {};
      for (let partIndex = 0; partIndex < currentParts.length; partIndex++) {
        const call = currentParts[partIndex]?.functionCall;
        if (!call) continue;
        const matchIndex = remaining.findIndex((resp) => resp.name === call.name);
        if (matchIndex !== -1) {
          responses[partIndex] = remaining.splice(matchIndex, 1)[0]!.response ?? {};
        }
      }
      if (remaining.length === 0) {
        paired.push({
          event: current,
          index: i,
          responses,
          rawEvent: { call: current, response: next },
        });
        i += 1;
        continue;
      }
    }
    paired.push({ event: current, index: i, rawEvent: current });
  }
  return paired;
}

export function EventCard({
  event,
  index,
  agents,
  responses,
  rawEvent,
}: {
  event: SessionEvent;
  index: number;
  agents?: AgentInfo[];
  responses?: Record<number, unknown>;
  rawEvent?: unknown;
}) {
  const parts = event.content?.parts ?? [];
  const outputSchema = agents?.find((agent) => agent.name === event.author)?.outputSchema;
  const isUser = event.author === "user";
  const textAsMarkdown = !isUser && !isPlainText(outputSchema);
  const align = isUser ? "end" : "start";
  return (
    <Message align={align}>
      <MessageContent>
        <MessageHeader className={cn("gap-2", isUser && "justify-end")}>
          <strong className="font-medium text-primary capitalize">
            {event.author ?? event.content?.role ?? "Event"}
          </strong>
          <span className="font-normal">
            {event.timestamp ? formatTime(event.timestamp) : `Event ${index + 1}`}
          </span>
        </MessageHeader>
        <Bubble
          align={align}
          variant={event.errorMessage ? "destructive" : isUser ? "tinted" : "ghost"}
        >
          <BubbleContent className="flex flex-col gap-2">
            {event.errorMessage && <p>{event.errorMessage}</p>}
            {parts.map((part, i) => (
              // Parts have no id and never reorder, so their position is the key.
              // oxlint-disable-next-line react/no-array-index-key
              <div key={i} className="flex flex-col gap-1">
                {part.text != null &&
                  (part.thought ? (
                    <Trace>
                      <ReasoningTrace text={part.text} />
                    </Trace>
                  ) : !parseJsonObject(part.text) ? (
                    textAsMarkdown ? (
                      <Markdown className="text-sm">{part.text}</Markdown>
                    ) : (
                      <div className="text-sm leading-relaxed whitespace-pre-wrap">{part.text}</div>
                    )
                  ) : (
                    <OutputText text={part.text} schema={outputSchema} />
                  ))}
                {part.functionCall && (
                  <Trace>
                    <ToolTrace
                      name={part.functionCall.name ?? "Tool call"}
                      args={part.functionCall.args ?? {}}
                      response={responses?.[i]}
                    />
                  </Trace>
                )}
                {part.functionResponse && (
                  <Trace>
                    <ToolTrace
                      name={part.functionResponse.name ?? "Tool response"}
                      label={`Result of ${part.functionResponse.name ?? "tool"}`}
                      response={part.functionResponse.response ?? {}}
                    />
                  </Trace>
                )}
              </div>
            ))}
          </BubbleContent>
        </Bubble>
        <MessageFooter className="w-full justify-start px-0">
          <Trace className="w-full">
            <ToolTrace
              name="Raw event"
              label="Raw event"
              icon={<Terminal />}
              response={rawEvent ?? event}
            />
          </Trace>
        </MessageFooter>
      </MessageContent>
    </Message>
  );
}
