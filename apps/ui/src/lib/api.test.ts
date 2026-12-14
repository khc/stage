import { describe, expect, mock, test } from "bun:test";

import {
  ApiError,
  type Job,
  type RunMode,
  createApi,
  formatBytes,
  inputExample,
  jobDetails,
  jobEnvNames,
  agentLabel,
  jobLabel,
  lastOutput,
  buildPrompt,
  parseJsonObject,
  promptError,
  quickServiceName,
  schemaFields,
  schemaRows,
  schemaSummary,
  streamAgUi,
  streamMessages,
  takesNoInput,
  taskTitle,
  withEvent,
} from "./api";

// An API whose fetches go to `respond`; `calls` records what the service would have received.
type Call = { url: string; method?: string; body?: unknown };
const serviceReplying = (respond: (call: Call) => Response) => {
  const calls: Call[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = {
      url: String(input instanceof Request ? input.url : input),
      method: init?.method,
      body: init?.body,
    };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  return { api: createApi("http://localhost", fetcher), calls };
};
const replying = (body: unknown, status = 200) =>
  serviceReplying(() => Response.json(body, { status }));
const replyingEmpty = (status = 204) => serviceReplying(() => new Response(null, { status }));

test("document upload posts multipart form data to the task's documents route", async () => {
  const { api, calls } = replying(
    { documentId: "d", filename: "a.txt", checksum: "d", contentType: "text/plain" },
    201,
  );
  await api.uploadDocument("task-1", new File(["hi"], "a.txt"));
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({
    url: "http://localhost/tasks/task-1/documents",
    method: "POST",
  });
  expect(calls[0]!.body).toBeInstanceOf(FormData);
  expect((calls[0]!.body as FormData).get("file")).toBeInstanceOf(File);
});

test("task creation sends only the saved contract input", async () => {
  const task = { taskId: "task-1", name: "Greeting", prompt: "hello", jobName: "worker" };
  const { api, calls } = replying(task, 201);
  expect(await api.create({ name: "Greeting", prompt: "hello", jobName: "worker" })).toEqual(
    task as never,
  );
  expect(calls[0]).toMatchObject({ url: "http://localhost/tasks", method: "POST" });
  expect(JSON.parse(calls[0]!.body as string)).toEqual({
    name: "Greeting",
    prompt: "hello",
    jobName: "worker",
  });
});

test("running a task submits once with no prompt or job override", async () => {
  const { api, calls } = replying({ operation: "op-1" }, 202);
  expect(await api.run("task-1")).toEqual({ operation: "op-1" });
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ url: "http://localhost/tasks/task-1/run", method: "POST" });
  expect(calls[0]!.body).toBeUndefined();
});

test("running a task on a chosen model posts only that model", async () => {
  const { api, calls } = replying({ operation: "op-1", sessionId: "s-new" }, 202);
  const model = { providerId: "p1", model: "m", reasoningEffort: "high" as const };
  await api.run("task-1", model);
  expect(JSON.parse(String(calls[0]!.body))).toEqual({ model });
});

test("a task's default model is set with PATCH, and cleared with null", async () => {
  const { api, calls } = replying({ taskId: "task-1", prompt: "p" });
  const defaultModel = { providerId: "p1", model: "m", reasoningEffort: "high" as const };
  await api.updateTask("task-1", { defaultModel });
  await api.updateTask("task-1", { defaultModel: null });
  expect(calls[0]).toMatchObject({ url: "http://localhost/tasks/task-1", method: "PATCH" });
  expect(JSON.parse(String(calls[0]!.body))).toEqual({ defaultModel });
  expect(JSON.parse(String(calls[1]!.body))).toEqual({ defaultModel: null });
});

test("session IDs are encoded and missing sessions reject rather than becoming empty content", async () => {
  const { api, calls } = replying({ error: "session_not_found" }, 404);
  await expect(api.session("task-1", "custom/id")).rejects.toMatchObject({
    status: 404,
    message: "This session could not be found for this task.",
  });
  expect(calls[0]!.url).toBe("http://localhost/tasks/task-1/sessions/custom%2Fid");
});

test("non-JSON server failures produce a readable error", async () => {
  const { api } = serviceReplying(() => new Response("unavailable", { status: 503 }));
  await expect(api.tasks()).rejects.toBeInstanceOf(ApiError);
  await expect(api.tasks()).rejects.toThrow("Request failed (503)");
});

test("a task with too many sub-tasks is explained when its delete is refused", async () => {
  const { api } = replying({ error: "too_many_subtasks" }, 409);
  await expect(api.deleteTask("task-1")).rejects.toThrow("more than 500 sub-tasks");
});

test("private upstream error details are not displayed", async () => {
  const { api } = replying({ error: "job_error", detail: "private credential details" }, 502);
  await expect(api.run("task-1")).rejects.toThrow("Cloud Run could not complete the request");
});

test("resuming a session posts sessionId and message to the run route", async () => {
  const { api, calls } = replying({ operation: "op-2" }, 202);
  expect(await api.resume("task-1", "s1", "answer")).toEqual({ operation: "op-2" });
  expect(calls[0]!.url).toBe("http://localhost/tasks/task-1/run");
  expect(JSON.parse(calls[0]!.body as string)).toEqual({ sessionId: "s1", message: "answer" });
});

test("starting a session with a message posts message to the run route", async () => {
  const { api, calls } = replying({ operation: "op-3", sessionId: "s-new" }, 202);
  expect(await api.startSession("task-1", "hello")).toEqual({
    operation: "op-3",
    sessionId: "s-new",
  });
  expect(calls[0]!.url).toBe("http://localhost/tasks/task-1/run");
  expect(JSON.parse(calls[0]!.body as string)).toEqual({ message: "hello" });
});

test("RunMode is the service's two modes, not an open type", () => {
  const modes: RunMode[] = ["quick", "workflow"];
  // @ts-expect-error not a run mode
  const bogus: RunMode = "bogus";
  expect(modes).toEqual(["quick", "workflow"]);
  expect(bogus).toBeDefined();
});

test("quick mode is sent in the body of the run route for startSession and resume", async () => {
  const { api, calls } = replying({ operation: "service", sessionId: "s-quick" }, 202);
  await api.startSession("task-1", "hello", undefined, "quick");
  await api.resume("task-1", "s-quick", "follow up", undefined, "quick");
  for (const call of calls) expect(call.url).toBe("http://localhost/tasks/task-1/run");
  expect(JSON.parse(calls[0]!.body as string)).toEqual({ message: "hello", mode: "quick" });
  expect(JSON.parse(calls[1]!.body as string)).toEqual({
    sessionId: "s-quick",
    message: "follow up",
    mode: "quick",
  });
});

test.each([
  [409, "quick_unavailable", "no Cloud Run service configured"],
  [502, "service_error", "Cloud Run service could not complete"],
  [429, "too_many_quick_runs", "Too many service runs"],
] as const)(
  "maps %s to a readable message and preserves sessionId",
  async (status, code, snippet) => {
    const { api } = replying({ error: code, sessionId: "s-err" }, status);
    await expect(api.startSession("task-1", "hello", undefined, "quick")).rejects.toMatchObject({
      status,
      code,
      sessionId: "s-err",
      message: expect.stringContaining(snippet),
    });
  },
);

test("withEvent appends new events once and updates the session time", () => {
  const session = {
    id: "s1",
    taskId: "t1",
    appName: "a",
    userId: "u",
    lastUpdateTime: 1,
    state: {},
    events: [{ id: "e1", timestamp: 1 }],
  };
  const next = withEvent(session, { id: "e2", timestamp: 5 });
  expect(next.events.map((e) => e.id)).toEqual(["e1", "e2"]);
  expect(next.lastUpdateTime).toBe(5);
  expect(withEvent(next, { id: "e2", timestamp: 9 })).toBe(next);
});

test("streamMessages parses events, ignores bad data and closes the source", () => {
  type Handler = (m: { data: string }) => void;
  const instances: { url: string; handlers: Handler[]; close: () => void }[] = [];
  const original = globalThis.EventSource;
  globalThis.EventSource = class {
    url: string;
    handlers: Handler[] = [];
    close = mock(() => {});
    constructor(url: string) {
      this.url = url;
      instances.push(this);
    }
    addEventListener(type: string, handler: Handler) {
      if (type === "message") this.handlers.push(handler);
    }
  } as never;
  try {
    const seen: unknown[] = [];
    const stop = streamMessages("t 1", "s/1", (e) => seen.push(e));
    const source = instances[0]!;
    expect(source.url).toBe("/tasks/t%201/sessions/s%2F1/messages");
    for (const handler of source.handlers) {
      handler({ data: '{"id":"e1"}' });
      handler({ data: "not json" });
    }
    expect(seen).toEqual([{ id: "e1" }]);
    stop();
    expect(source.close).toHaveBeenCalled();
  } finally {
    globalThis.EventSource = original;
  }
});

describe("streamAgUi", () => {
  type Handler = (m: { data: string }) => void;
  type Fake = {
    url: string;
    readyState: number;
    handlers: Record<string, Handler[]>;
    close: () => void;
  };
  const withFake = (run: () => void) => {
    const instances: Fake[] = [];
    const original = globalThis.EventSource;
    globalThis.EventSource = class {
      url: string;
      readyState = 0;
      handlers: Record<string, Handler[]> = {};
      close = mock(() => {
        this.readyState = 2;
      });
      constructor(url: string) {
        this.url = url;
        instances.push(this);
      }
      addEventListener(type: string, handler: Handler) {
        (this.handlers[type] ??= []).push(handler);
      }
    } as never;
    try {
      run();
      return instances;
    } finally {
      globalThis.EventSource = original;
    }
  };
  const open = () => {
    const seen = { events: [] as unknown[], ends: 0, errors: 0, order: [] as string[] };
    let source!: Fake;
    let stop!: () => void;
    withFake(() => {
      stop = streamAgUi("t 1", "s/1", {
        onEvent: (e) => {
          seen.events.push(e);
          seen.order.push("event");
        },
        onEnd: () => {
          seen.ends++;
          seen.order.push(`end:${source.readyState}`);
        },
        onError: () => seen.errors++,
      });
    }).forEach((s) => (source = s));
    return { seen, source, stop };
  };
  const send = (source: Fake, data: string) =>
    source.handlers["message"]!.forEach((h) => h({ data }));

  test("reads the encoded ag-ui path and listens to message events only", () => {
    const { source } = open();
    expect(source.url).toBe("/tasks/t%201/sessions/s%2F1/ag-ui");
    expect(Object.keys(source.handlers).toSorted()).toEqual(["error", "message"]);
  });

  test("passes events on and drops malformed or untyped data", () => {
    const { seen, source } = open();
    send(source, '{"type":"TEXT_MESSAGE_START","messageId":"m"}');
    send(source, "not json");
    send(source, "null");
    send(source, '{"no":"type"}');
    expect(seen.events).toEqual([{ type: "TEXT_MESSAGE_START", messageId: "m" }]);
    expect(seen.ends).toBe(0);
  });

  test("closes the source before it reports the end, on either terminal event", () => {
    for (const type of ["RUN_FINISHED", "RUN_ERROR"]) {
      const { seen, source } = open();
      send(source, JSON.stringify({ type }));
      expect(seen.order).toEqual(["event", "end:2"]);
      expect(source.close).toHaveBeenCalledTimes(1);
    }
  });

  test("reports an error only once the browser has given up reconnecting", () => {
    const { seen, source } = open();
    const fail = () => source.handlers["error"]!.forEach((h) => h({ data: "" }));
    source.readyState = 0;
    fail();
    expect(seen.errors).toBe(0);
    source.readyState = 2;
    fail();
    expect(seen.errors).toBe(1);
  });

  test("the returned function closes the source", () => {
    const { source, stop } = open();
    stop();
    expect(source.close).toHaveBeenCalled();
  });
});

test("stopping a session's run sends POST to its stop path and accepts 204", async () => {
  const { api, calls } = replyingEmpty();
  expect(await api.stopRun("task-1", "s/1")).toBeUndefined();
  expect(calls[0]).toMatchObject({
    url: "http://localhost/tasks/task-1/sessions/s%2F1/stop",
    method: "POST",
  });
});

test("deleting a session sends DELETE to the encoded path and accepts 204", async () => {
  const { api, calls } = replyingEmpty();
  expect(await api.deleteSession("task-1", "s/1")).toBeUndefined();
  expect(calls[0]).toMatchObject({
    url: "http://localhost/tasks/task-1/sessions/s%2F1",
    method: "DELETE",
  });
});

test("session stats are fetched from the encoded stats path", async () => {
  const stats = { events: 2, llmCalls: 1, tokens: { total: 9 } };
  const { api, calls } = replying(stats);
  expect(await api.stats("task-1", "s/1")).toEqual(stats as never);
  expect(calls[0]!.url).toBe("http://localhost/tasks/task-1/sessions/s%2F1/stats");
});

test("task creation sends agentName only when provided", async () => {
  const { api, calls } = replying({ taskId: "t", name: "Task", prompt: "p", jobName: "j" }, 201);
  await api.create({ name: "Task", prompt: "p", jobName: "j", agentName: "researcher" });
  await api.create({ name: "Task", prompt: "p", jobName: "j", agentName: undefined });
  expect(calls.map((c) => JSON.parse(c.body as string))).toEqual([
    { name: "Task", prompt: "p", jobName: "j", agentName: "researcher" },
    { name: "Task", prompt: "p", jobName: "j" },
  ]);
});

test("job agents are fetched from the encoded job path", async () => {
  const body = { agents: [{ name: "assistant" }] };
  const { api, calls } = replying(body);
  expect(await api.agents("my-job")).toEqual(body);
  expect(calls[0]!.url).toBe("http://localhost/jobs/my-job/agents");
});

test("registering a job's agents posts to the encoded register path", async () => {
  const { api, calls } = replying({ operation: "op-3" }, 202);
  expect(await api.registerAgents("my-job")).toEqual({ operation: "op-3" });
  expect(calls[0]).toMatchObject({ url: "http://localhost/jobs/my-job/register", method: "POST" });
});

test("lastOutput returns the newest visible agent text, skipping tools, thoughts and the user", () => {
  const text = (t: string, extra = {}) => ({
    author: "assistant",
    content: { role: "model", parts: [{ text: t, ...extra }] },
  });
  const events = [
    { author: "user", content: { role: "user", parts: [{ text: "hi" }] } },
    text("first answer", { timestamp: 1 }),
    { ...text("newest answer"), timestamp: 7 },
    {
      author: "assistant",
      content: { role: "model", parts: [{ functionCall: { name: "t" } }] },
    },
    {
      author: "assistant",
      content: { role: "user", parts: [{ functionResponse: { name: "t" } }] },
    },
    text("hidden thought", { thought: true }),
  ];
  expect(lastOutput(events)).toEqual({ text: "newest answer", timestamp: 7, author: "assistant" });
  expect(lastOutput([])).toBeUndefined();
  expect(lastOutput([events[0]!])).toBeUndefined();
});

test("schemaSummary describes primitives, objects, arrays and enums", () => {
  expect(schemaSummary(undefined)).toBe("Not described");
  expect(schemaSummary({ type: "string" })).toBe("string");
  expect(
    schemaSummary({
      type: "object",
      properties: {
        city: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        unit: { enum: ["c", "f"] },
      },
    }),
  ).toBe('{ city: string, tags: string[], unit: "c" | "f" }');
  expect(schemaSummary({})).toBe("any");
});

test("structured input helpers build an example and validate the prompt", () => {
  const schema = {
    type: "object",
    required: ["topic"],
    properties: { topic: { type: "string" } },
  };
  expect(inputExample(schema)).toBe('{"topic":""}');
  expect(inputExample({ type: "string" })).toBeUndefined();
  expect(promptError(schema, '{"topic":"rain"}')).toBeUndefined();
  expect(promptError(schema, "rain")).toContain("JSON object");
  expect(promptError(schema, "[1]")).toContain("JSON object");
  expect(promptError(schema, "{}")).toBe("Missing required field: topic.");
  expect(promptError({ type: "string" }, "anything")).toBeUndefined();
  expect(promptError(schema, "  ")).toBeUndefined();
  expect(parseJsonObject('{"a":1}')).toEqual({ a: 1 });
  expect(parseJsonObject("nope")).toBeUndefined();
});

test("jobDetails summarises a Cloud Run job and jobEnvNames lists names only", () => {
  const job = {
    name: "projects/p/locations/l/jobs/my-job",
    createTime: { seconds: "1794425567", nanos: 922767631 },
    executionCount: 36,
    terminalCondition: { state: "CONDITION_SUCCEEDED" as const },
    latestCreatedExecution: { name: "my-job-abcde" },
    template: {
      taskCount: 1,
      parallelism: 0,
      template: {
        maxRetries: 3,
        timeout: { seconds: "600", nanos: 0 },
        serviceAccount: "",
        executionEnvironment: "EXECUTION_ENVIRONMENT_GEN2" as const,
        containers: [
          {
            image: "agent:latest",
            resources: { limits: { cpu: "1000m", memory: "512Mi" } },
            env: [{ name: "A" }, { name: "B" }, {}],
          },
        ],
      },
    },
  };
  const rows = Object.fromEntries(jobDetails(job));
  expect(rows).toMatchObject({
    Status: "Ready",
    Image: "agent:latest",
    "Tasks per execution": "1",
    Parallelism: "Default",
    "Max retries": "3",
    Timeout: "10m",
    CPU: "1000m",
    Memory: "512Mi",
    "Service account": "Default",
    Environment: "GEN2",
    Executions: "36",
    "Latest execution": "my-job-abcde",
  });
  expect(rows.Created).toBeString();
  expect(rows).not.toHaveProperty("Updated");
  expect(jobEnvNames(job)).toEqual(["A", "B"]);
  expect(jobDetails({})).toEqual([
    ["Parallelism", "Default"],
    ["Service account", "Default"],
  ]);
});

test("schemaFields maps a structured schema to form fields", () => {
  const fields = schemaFields({
    type: "object",
    required: ["topic"],
    properties: {
      topic: { type: "string", description: "The subject." },
      lines: { type: "integer", minimum: 1, maximum: 5 },
      loud: { type: "boolean" },
      tone: { type: "string", enum: ["calm", "wild"] },
      extra: { type: "array", items: { type: "string" } },
    },
  });
  expect(fields?.map((f) => [f.key, f.kind, f.required])).toEqual([
    ["topic", "string", true],
    ["lines", "number", false],
    ["loud", "boolean", false],
    ["tone", "enum", false],
    ["extra", "json", false],
  ]);
  expect(fields?.[0]?.description).toBe("The subject.");
  expect(schemaFields({ type: "string" })).toBeUndefined();
  expect(schemaFields({ type: "object", properties: {} })).toBeUndefined();
  expect(schemaFields(undefined)).toBeUndefined();
});

test("buildPrompt turns values into JSON and reports the first problem", () => {
  const fields = schemaFields({
    type: "object",
    required: ["topic"],
    properties: {
      topic: { type: "string" },
      lines: { type: "integer", minimum: 1, maximum: 5 },
      loud: { type: "boolean" },
      extra: { type: "array" },
    },
  })!;
  expect(
    buildPrompt(fields, {
      topic: "rain",
      lines: "3",
      loud: true,
      extra: "[1,2]",
    }),
  ).toEqual({
    prompt: '{"topic":"rain","lines":3,"loud":true,"extra":[1,2]}',
  });
  expect(buildPrompt(fields, { topic: "rain" })).toEqual({
    prompt: '{"topic":"rain","loud":false}',
  });
  expect(buildPrompt(fields, { topic: " " })).toEqual({
    error: "topic is required.",
  });
  expect(buildPrompt(fields, { topic: "a", lines: "2.5" })).toEqual({
    error: "lines must be a whole number.",
  });
  expect(buildPrompt(fields, { topic: "a", lines: "9" })).toEqual({
    error: "lines must be at most 5.",
  });
  expect(buildPrompt(fields, { topic: "a", extra: "{" })).toEqual({
    error: "extra must be valid JSON.",
  });
});

test("deleting a task sends DELETE to its path and accepts 204", async () => {
  const { api, calls } = replyingEmpty();
  expect(await api.deleteTask("task-1")).toBeUndefined();
  expect(calls[0]).toMatchObject({ url: "http://localhost/tasks/task-1", method: "DELETE" });
});

test("takesNoInput is true only for an object schema without properties", () => {
  expect(takesNoInput({ type: "object", properties: {} })).toBe(true);
  expect(takesNoInput({ type: "object", properties: { topic: { type: "string" } } })).toBe(false);
  expect(takesNoInput({ type: "string" })).toBe(false);
  expect(takesNoInput(undefined)).toBe(false);
});

test("schemaRows lists each property with type, required flag and description", () => {
  expect(
    schemaRows({
      type: "object",
      required: ["summary"],
      properties: {
        summary: { type: "string", description: "A summary." },
        bulletpoints: { type: "array", items: { type: "string" } },
      },
    }),
  ).toEqual([
    { name: "summary", type: "string", required: true, description: "A summary." },
    { name: "bulletpoints", type: "string[]", required: false, description: undefined },
  ]);
  expect(schemaRows({ type: "string" })).toEqual([]);
});

test("taskTitle prefers the task name and falls back for legacy tasks", () => {
  expect(
    taskTitle({
      taskId: "t",
      name: "Haiku about rain",
      prompt: "Write a haiku",
      agentName: "haiku",
    }),
  ).toBe("Haiku about rain");
  expect(taskTitle({ taskId: "t", prompt: "Write a haiku", agentName: "haiku" })).toBe(
    "Write a haiku",
  );
  expect(taskTitle({ taskId: "t", prompt: "{}", agentName: "document-analyser" })).toBe(
    "Document analyser",
  );
  expect(taskTitle({ taskId: "t", prompt: "{}", agentName: "document_analyser" })).toBe(
    "Document analyser",
  );
  expect(taskTitle({ taskId: "t", prompt: "{}" })).toBe("Untitled task");
});

test("quickServiceName names the quick service of a job", () => {
  expect(quickServiceName("stage--knowledge-agents--job-lcl")).toBe(
    "stage--knowledge-agents--svc-lcl",
  );
});

test("jobLabel shows the display name, else the short job name", () => {
  const name = "projects/p/locations/l/jobs/poet-agents";
  expect(jobLabel({ name, displayName: "Poet" } as Job)).toBe("Poet");
  expect(jobLabel({ name } as Job)).toBe("poet-agents");
  expect(jobLabel({ name, displayName: "" } as Job)).toBe("poet-agents");
});

test("agentLabel shows the display name, else the technical agent name", () => {
  expect(agentLabel({ name: "haiku-poet", displayName: "Haiku poet" })).toBe("Haiku poet");
  expect(agentLabel({ name: "haiku-poet" })).toBe("haiku-poet");
  expect(agentLabel({ name: "haiku-poet", displayName: "" })).toBe("haiku-poet");
});

test("formatBytes picks a readable unit", () => {
  expect(formatBytes(0)).toBe("0 B");
  expect(formatBytes(1023)).toBe("1023 B");
  expect(formatBytes(1536)).toBe("1.5 KB");
  expect(formatBytes(320 * 1024)).toBe("320 KB");
  expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
  expect(formatBytes(25 * 1024 * 1024)).toBe("25 MB");
  expect(formatBytes(1024 * 1024 - 1)).toBe("1.0 MB");
});
