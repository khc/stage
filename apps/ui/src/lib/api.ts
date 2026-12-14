import { EventType, type AGUIEvent } from "@ag-ui/core";
import { treaty } from "@elysiajs/eden";
import type { App } from "@stage/control-service/app";

// Cloud Run timestamps and durations arrive as { seconds, nanos }.
// On the wire `seconds` is a string or a number; the generated types also allow a Long.
export type Timestamp = {
  seconds?: string | number | { toString(): string } | null;
  nanos?: number | null;
} | null;
export type SessionEvent = {
  id?: string;
  author?: string;
  timestamp?: number;
  errorMessage?: string;
  content?: {
    role?: string;
    parts?: {
      text?: string;
      thought?: boolean;
      functionCall?: { name?: string; args?: unknown };
      functionResponse?: { name?: string; response?: unknown };
    }[];
  };
};
export type JsonSchema = {
  type?: string | string[];
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: unknown[];
  title?: string;
  minimum?: number;
  maximum?: number;
};
export type AgentInfo = {
  name: string;
  displayName?: string;
  description?: string;
  inputSchema?: JsonSchema;
  outputSchema?: JsonSchema;
};
export type Session = SessionSummary & {
  state: Record<string, unknown>;
  events: SessionEvent[];
};

export class ApiError extends Error {
  status: number;
  code?: string;
  sessionId?: string;
  constructor(status: number, message: string, code?: string, sessionId?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.sessionId = sessionId;
  }
}
// The model a task or a message is given: a provider and one of its models. Derived from the service
// client, not from `Api`, which would make the types refer to each other.
type Client = ReturnType<typeof treaty<App>>;
export type ModelRef = NonNullable<Parameters<Client["tasks"]["post"]>[0]["defaultModel"]>;
// The run modes the service accepts in the body of a run, from its own schema.
import type { RunMode } from "@stage/control-service/modules/tasks/tasks-model";
export type { RunMode };

const messages: Record<string, string> = {
  task_not_found: "This task could not be found.",
  too_many_subtasks: "This task has more than 500 sub-tasks, so it cannot be deleted in one go.",
  task_not_executable: "This task needs a valid job name before it can run.",
  session_not_found: "This session could not be found for this task.",
  message_pending: "Your previous message is still being delivered. Try again in a minute.",
  run_in_progress: "This session is still running. Wait for it to finish before continuing.",
  quick_unavailable: "This agent has no Cloud Run service configured. Switch to Job mode.",
  too_many_quick_runs:
    "Too many service runs are already in flight. Try again in a moment or switch to Job mode.",
  service_error:
    "Cloud Run service could not complete the request. Check the service configuration and try again.",
  job_error: "Cloud Run could not complete the request. Check the job configuration and try again.",
  task_error: "Tasks could not be loaded. Check the service connection and try again.",
  session_error: "Sessions could not be loaded. Try again in a moment.",
  document_error: "Documents could not be loaded or saved. Try again in a moment.",
  document_not_found: "This document could not be found for this task.",
  file_required: "Choose a file to upload.",
  file_too_large: "This file is too large to upload (25 MB maximum).",
  document_too_large: "The text extracted from this file is too large to store.",
  extraction_failed: "The content of this file could not be extracted.",
  not_supported: "Document upload is not configured on the server.",
  unknown_job: "This job is not allowed. Choose one of the jobs listed.",
  unknown_agent: "This job has no such registered agent.",
  unknown_model: "This model is not available. Choose another one in the model picker.",
  provider_not_found: "This provider could not be found.",
  provider_error: "Providers could not be loaded or saved. Try again in a moment.",
  provider_models_error:
    "Could not fetch models from the provider API. Check the API key and Base URL.",
  api_key_required: "Enter an API key (or save one on this provider) before fetching models.",
  invalid_api_key: "API key contains unsupported control characters.",
  invalid_base_url: "Base URL must be a valid http:// or https:// address.",
  invalid_request: "The request could not be read. Check the entered values and try again.",
  invalid_resume: "A reply needs a session and a message that is not blank.",
  cross_site_request: "The service refused a request that came from another site.",
};
// Throws an ApiError with a readable message for a failed call; returns its data otherwise.
type Reply = { data: unknown; error: { status: unknown; value: unknown } | null; status: number };
const fail = (reply: Reply): never => {
  const body = reply.error?.value as { error?: unknown; sessionId?: unknown } | null;
  const code = typeof body?.error === "string" ? body.error : "";
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId : undefined;
  throw new ApiError(
    reply.status,
    messages[code] ??
      (reply.status === 400
        ? "Check the entered values and try again."
        : `Request failed (${reply.status}). Please try again.`),
    code || undefined,
    sessionId,
  );
};
async function unwrap<R extends Reply>(call: Promise<R>): Promise<NonNullable<R["data"]>> {
  const reply = await call;
  if (reply.error) fail(reply);
  return reply.data as NonNullable<R["data"]>;
}
const unwrapVoid = async (call: Promise<Reply>): Promise<void> => {
  const reply = await call;
  if (reply.error) fail(reply);
};

// Eden does not encode path parameters, and a session id may hold any character.
const enc = encodeURIComponent;

// The service's API, typed from the service itself (`App`): paths, bodies and replies come from
// its routes, so a change there is a type error here. `fetcher` is for tests.
export const createApi = (baseUrl: string, fetcher?: typeof fetch) => {
  const client = treaty<App>(baseUrl, fetcher ? { fetcher } : undefined);
  const task = (id: string) => client.tasks({ taskId: enc(id) });
  const session = (taskId: string, sessionId: string) =>
    task(taskId).sessions({ sessionId: enc(sessionId) });
  const job = (jobName: string) => client.jobs({ jobName: enc(jobName) });
  const provider = (providerId: string) => client.providers({ providerId: enc(providerId) });
  return {
    health: () => unwrap(client.health.get()),
    tasks: () => unwrap(client.tasks.get()),
    jobs: () => unwrap(client.jobs.get()),
    providers: () => unwrap(client.providers.get()),
    provider: (id: string) => unwrap(provider(id).get()),
    createProvider: (input: Parameters<typeof client.providers.post>[0]) =>
      unwrap(client.providers.post(input)),
    updateProvider: (id: string, input: Parameters<ReturnType<typeof provider>["patch"]>[0]) =>
      unwrap(provider(id).patch(input)),
    deleteProvider: (id: string) => unwrapVoid(provider(id).delete()),
    fetchProviderModels: (input: Parameters<typeof client.providers.models.post>[0]) =>
      unwrap(client.providers.models.post(input)),
    task: (id: string) => unwrap(task(id).get()),
    // Sets the task's default model with its effort; null removes it.
    updateTask: (id: string, body: { defaultModel: ModelRef | null }) =>
      unwrap(task(id).patch(body)),
    create: (input: {
      name: string;
      prompt: string;
      jobName: string;
      agentName?: string;
      defaultModel?: ModelRef;
    }) => unwrap(client.tasks.post(input)),
    // A plain run of the task's prompt; with a model, it runs on that model in a new session.
    run: (id: string, model?: ModelRef) =>
      unwrap(model ? task(id).run.post({ model }) : task(id).run.post()),
    startSession: (taskId: string, message: string, model?: ModelRef, mode?: RunMode) =>
      unwrap(task(taskId).run.post({ message, ...(model && { model }), ...(mode && { mode }) })),
    resume: (
      taskId: string,
      sessionId: string,
      message: string,
      model?: ModelRef,
      mode?: RunMode,
    ) =>
      unwrap(
        task(taskId).run.post({
          sessionId,
          message,
          ...(model && { model }),
          ...(mode && { mode }),
        }),
      ),
    registerAgents: (jobName: string) => unwrap(job(jobName).register.post()),
    agents: (jobName: string) => unwrap(job(jobName).agents.get()),
    stats: (taskId: string, sessionId: string) => unwrap(session(taskId, sessionId).stats.get()),
    deleteTask: (id: string) => unwrapVoid(task(id).delete()),
    deleteSession: (taskId: string, sessionId: string) =>
      unwrapVoid(session(taskId, sessionId).delete()),
    // Stops the session's run in progress; it is recorded as failed, stopped by the user.
    stopRun: (taskId: string, sessionId: string) =>
      unwrapVoid(session(taskId, sessionId).stop.post()),
    documents: (id: string) => unwrap(task(id).documents.get()),
    uploadDocument: (id: string, file: File) => unwrap(task(id).documents.post({ file })),
    deleteDocument: (id: string, documentId: string) =>
      unwrapVoid(
        task(id)
          .documents({ documentId: enc(documentId) })
          .delete(),
      ),
    sessions: (id: string) => unwrap(task(id).sessions.get()),
    session: (taskId: string, sessionId: string) => unwrap(session(taskId, sessionId).get()),
  };
};
export type Api = ReturnType<typeof createApi>;
export const api = createApi(
  typeof window === "undefined" ? "http://localhost" : window.location.origin,
);

// What the service returns, for the types the UI shares with it.
// `sessionCount` and `lastUpdateTime` come only with the list.
export type Task = Awaited<ReturnType<Api["task"]>> & {
  sessionCount?: number;
  lastUpdateTime?: number;
};
export type DocumentSummary = Awaited<ReturnType<Api["documents"]>>["documents"][number];
export type SessionSummary = Awaited<ReturnType<Api["sessions"]>>["sessions"][number];
export type RunState = NonNullable<SessionSummary["run"]>;
export type Job = Awaited<ReturnType<Api["jobs"]>>["jobs"][number];
export type Provider = Awaited<ReturnType<Api["providers"]>>["providers"][number];
export type ProviderKind = Provider["kind"];
export type SessionStats = Awaited<ReturnType<Api["stats"]>>;

// Opens the session message stream (SSE); the server replays stored events
// first, so callers must tolerate duplicates. Returns a function that closes it.
export const streamMessages = (
  taskId: string,
  sessionId: string,
  onEvent: (event: SessionEvent) => void,
) => {
  const source = new EventSource(
    `/tasks/${encodeURIComponent(taskId)}/sessions/${encodeURIComponent(sessionId)}/messages`,
  );
  source.addEventListener("message", (message) => {
    try {
      onEvent(JSON.parse(message.data) as SessionEvent);
    } catch {
      // Ignore a malformed message; the periodic refetch still has the event.
    }
  });
  return () => source.close();
};
export type AgUiHandlers = {
  onEvent: (event: AGUIEvent) => void;
  // The run ended and the source is already closed.
  onEnd: () => void;
  // The browser gave up reconnecting.
  onError: () => void;
};

// Opens the session as AG-UI events (SSE). The server replays the stored events first and ends the
// stream with RUN_FINISHED or RUN_ERROR; the source is closed on that event, because a browser
// EventSource would otherwise reconnect and replay the session again. Returns a function that closes it.
export const streamAgUi = (taskId: string, sessionId: string, handlers: AgUiHandlers) => {
  const source = new EventSource(
    `/tasks/${encodeURIComponent(taskId)}/sessions/${encodeURIComponent(sessionId)}/ag-ui`,
  );
  source.addEventListener("message", (message) => {
    let event: AGUIEvent;
    try {
      event = JSON.parse(message.data) as AGUIEvent;
    } catch {
      return;
    }
    if (typeof event?.type !== "string") return;
    handlers.onEvent(event);
    if (event.type === EventType.RUN_FINISHED || event.type === EventType.RUN_ERROR) {
      source.close();
      handlers.onEnd();
    }
  });
  // 2 is EventSource.CLOSED; while it is still connecting the browser retries by itself.
  source.addEventListener("error", () => {
    if (source.readyState === 2) handlers.onError();
  });
  return () => source.close();
};
export const withEvent = (session: Session, event: SessionEvent): Session =>
  event.id && session.events.some((e) => e.id === event.id)
    ? session
    : {
        ...session,
        events: [...session.events, event],
        lastUpdateTime: event.timestamp ?? session.lastUpdateTime,
      };
// The last text the agent produced: the newest non-user event with visible
// text and no tool call or tool result.
export const lastOutput = (events: SessionEvent[]) => {
  for (const event of events.toReversed()) {
    if (event.author === "user" || event.content?.role === "user") continue;
    const parts = event.content?.parts ?? [];
    if (parts.some((p) => p.functionCall || p.functionResponse)) continue;
    const text = parts
      .filter((p) => p.text && !p.thought)
      .map((p) => p.text)
      .join("")
      .trim();
    if (text) return { text, timestamp: event.timestamp, author: event.author };
  }
};
// A short human description of a JSON Schema: its own description for plain
// values, otherwise its shape, e.g. "{ city: string, days: number }".
export const schemaSummary = (schema?: JsonSchema): string => {
  if (!schema) return "Not described";
  const type = [schema.type].flat().join(" | ");
  if (schema.properties)
    return `{ ${Object.entries(schema.properties)
      .map(([key, value]) => `${key}: ${schemaSummary(value)}`)
      .join(", ")} }`;
  if (schema.items) return `${schemaSummary(schema.items)}[]`;
  if (schema.enum) return schema.enum.map((v) => JSON.stringify(v)).join(" | ");
  return type || "any";
};
// One row per top-level property of an object schema, for showing each
// field's type, whether it is required and its description.
export const schemaRows = (schema?: JsonSchema) =>
  Object.entries(schema?.properties ?? {}).map(([name, value]) => ({
    name,
    type: schemaSummary(value),
    required: !!schema?.required?.includes(name),
    description: value.description,
  }));
// A task's heading: its explicit name, otherwise its prompt or agent name for legacy tasks.
export const taskTitle = (task: Task) => {
  const title = task.name?.trim();
  if (title) return title;
  if (task.prompt.trim() !== "{}") return task.prompt;
  const name = task.agentName?.replace(/[_-]+/g, " ");
  return name ? name[0]!.toUpperCase() + name.slice(1) : "Untitled task";
};
export const parseJsonObject = (text: string) => {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
};
const isStructured = (schema?: JsonSchema) => schema?.type === "object";
// An example message for a structured input schema, e.g. {"topic": ""}.
export const inputExample = (schema?: JsonSchema) =>
  isStructured(schema)
    ? JSON.stringify(
        Object.fromEntries(Object.keys(schema?.properties ?? {}).map((key) => [key, ""])),
      )
    : undefined;
// A structured agent with no properties takes no input: its message is {}.
export const takesNoInput = (schema?: JsonSchema) =>
  isStructured(schema) && !Object.keys(schema?.properties ?? {}).length;
// Structured agents take a JSON message; text agents take anything.
export const promptError = (schema: JsonSchema | undefined, prompt: string) => {
  if (!isStructured(schema) || !prompt.trim()) return undefined;
  const value = parseJsonObject(prompt);
  if (!value) return "This agent expects a JSON object as its prompt.";
  const missing = (schema?.required ?? []).filter((key) => !(key in value));
  return missing.length
    ? `Missing required field${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}.`
    : undefined;
};
const timestampMs = (t?: Timestamp) =>
  t?.seconds == null
    ? undefined
    : Number(String(t.seconds)) * 1000 + Math.floor((t.nanos ?? 0) / 1e6);
const formatDuration = (t?: Timestamp) => {
  const seconds = t?.seconds == null ? undefined : Number(String(t.seconds));
  if (seconds == null) return undefined;
  if (seconds % 3600 === 0 && seconds) return `${seconds / 3600}h`;
  if (seconds % 60 === 0 && seconds) return `${seconds / 60}m`;
  return `${seconds}s`;
};
const when = (t?: Timestamp) => {
  const ms = timestampMs(t);
  return ms === undefined ? undefined : formatTime(ms);
};
const conditionLabel = (state?: string | number | null) =>
  state === "CONDITION_SUCCEEDED"
    ? "Ready"
    : state == null
      ? undefined
      : String(state).replace("CONDITION_", "").toLowerCase();
export const jobEnvNames = (job: Job) =>
  (job.template?.template?.containers?.[0]?.env ?? []).flatMap((e) => (e.name ? [e.name] : []));
// Label/value rows for a job's detail pane; unknown fields are left out.
export const jobDetails = (job: Job): [string, string][] => {
  const task = job.template?.template;
  const container = task?.containers?.[0];
  const limits = container?.resources?.limits;
  const rows: [string, string | undefined][] = [
    ["Status", conditionLabel(job.terminalCondition?.state)],
    ["Image", container?.image ?? undefined],
    ["Tasks per execution", job.template?.taskCount?.toString()],
    ["Parallelism", job.template?.parallelism ? String(job.template.parallelism) : "Default"],
    ["Max retries", task?.maxRetries?.toString()],
    ["Timeout", formatDuration(task?.timeout)],
    ["CPU", limits?.cpu],
    ["Memory", limits?.memory],
    ["Service account", task?.serviceAccount || "Default"],
    ["Environment", String(task?.executionEnvironment ?? "").replace("EXECUTION_ENVIRONMENT_", "")],
    ["Created", when(job.createTime)],
    ["Updated", when(job.updateTime)],
    ["Executions", job.executionCount?.toString()],
    ["Latest execution", job.latestCreatedExecution?.name || undefined],
  ];
  return rows.filter((row): row is [string, string] => !!row[1]);
};
export type FormField = {
  key: string;
  label: string;
  description?: string;
  required: boolean;
  kind: "string" | "number" | "boolean" | "enum" | "json";
  options?: string[];
  integer?: boolean;
  min?: number;
  max?: number;
};
export type FormValues = Record<string, string | boolean>;

// Fields for a structured input schema: one per top-level property. Plain
// strings, numbers, booleans and enums get their own control; anything
// nested falls back to a JSON field. Undefined when the schema is not an
// object with properties (those agents take a free-text prompt).
const toField = (key: string, value: JsonSchema, schema: JsonSchema): FormField => {
  const type = [value.type].flat()[0];
  const base = {
    key,
    label: value.title ?? key,
    description: value.description,
    required: !!schema.required?.includes(key),
  };
  if (value.enum && value.enum.every((o) => typeof o === "string"))
    return { ...base, kind: "enum", options: value.enum as string[] };
  if (type === "string") return { ...base, kind: "string" };
  if (type === "number" || type === "integer")
    return {
      ...base,
      kind: "number",
      integer: type === "integer",
      min: value.minimum,
      max: value.maximum,
    };
  if (type === "boolean") return { ...base, kind: "boolean" };
  return { ...base, kind: "json" };
};
export const schemaFields = (schema?: JsonSchema): FormField[] | undefined => {
  if (!isStructured(schema) || !schema?.properties) return undefined;
  const fields = Object.entries(schema.properties).map(([key, value]) =>
    toField(key, value, schema),
  );
  return fields.length ? fields : undefined;
};
// The JSON message for the field values, or the first problem with them.
export const buildPrompt = (
  fields: FormField[],
  values: FormValues,
): { prompt: string } | { error: string } => {
  const result: Record<string, unknown> = {};
  for (const field of fields) {
    const raw = values[field.key];
    if (field.kind === "boolean") {
      result[field.key] = raw === true;
      continue;
    }
    const text = typeof raw === "string" ? raw.trim() : "";
    if (!text) {
      if (field.required) return { error: `${field.label} is required.` };
      continue;
    }
    if (field.kind === "number") {
      const number = Number(text);
      if (!Number.isFinite(number) || (field.integer && !Number.isInteger(number)))
        return {
          error: `${field.label} must be ${field.integer ? "a whole number" : "a number"}.`,
        };
      if (field.min !== undefined && number < field.min)
        return { error: `${field.label} must be at least ${field.min}.` };
      if (field.max !== undefined && number > field.max)
        return { error: `${field.label} must be at most ${field.max}.` };
      result[field.key] = number;
    } else if (field.kind === "json") {
      try {
        result[field.key] = JSON.parse(text);
      } catch {
        return { error: `${field.label} must be valid JSON.` };
      }
    } else {
      result[field.key] = field.kind === "string" ? raw : text;
    }
  }
  return { prompt: JSON.stringify(result) };
};
export const shortJobName = (job: Job) => job.name?.split("/").at(-1) ?? "Unnamed job";
// How an agent is titled: the display name its image registered, else the technical name.
export const agentLabel = (agent: AgentInfo) => agent.displayName || agent.name;
// How a job is titled: the display name its image registered, else the short name.
export const jobLabel = (job: Job) => job.displayName || shortJobName(job);
// A job's quick service is named like the job, with `svc` in place of `job` (docs/naming-rules.md).
export const quickServiceName = (jobName: string) => jobName.replace(/--job-/, "--svc-");
// A byte count for people: 1.5 MB, 320 KB, 12 B.
export const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (Math.round(value) >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
};
// ADK records event/session timestamps in milliseconds in this repository.
export const formatTime = (timestamp: number) =>
  new Date(timestamp).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
export const timeAgo = (timestamp: number, now = Date.now()) => {
  const seconds = Math.round((timestamp - now) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86_400],
    ["hour", 3600],
    ["minute", 60],
  ];
  for (const [unit, size] of units)
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
  return "Just now";
};
