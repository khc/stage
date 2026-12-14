import { describe, expect, mock, spyOn, test } from "bun:test";

import { createEvent } from "@google/adk";
import { toAgentCard } from "@stage/agents/agent-registry";

import { createApp, type AppDeps } from "./app";
import { DependencyError } from "./errors";
import { createA2aService } from "./modules/a2a/a2a-service";
import type { AgentsService } from "./modules/agents/agents-service";
import type { EventsService } from "./modules/events/events-service";
import type { ProvidersService } from "./modules/providers/providers-service";
import type { DocumentsService } from "./modules/tasks/documents/documents-service";
import type { SessionsService } from "./modules/tasks/sessions/sessions-service";
import type { TasksService } from "./modules/tasks/tasks-service";

const task = {
  taskId: "5f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a10",
  name: "Greeting task",
  prompt: "hi",
  jobName: "my-job",
  documents: [],
};
const tasksService = (overrides: Partial<TasksService> = {}): TasksService => ({
  create: async (input) => ({ status: "created", task: { ...task, ...input } }),
  list: async () => [{ ...task, sessionCount: 0 }],
  get: async (id) => (id === task.taskId ? task : undefined),
  delete: async (id) => (id === task.taskId ? "deleted" : "not_found"),
  update: async (id, { defaultModel }) =>
    id === task.taskId
      ? { status: "updated", task: { ...task, ...(defaultModel && { defaultModel }) } }
      : { status: "task_not_found" },
  run: async (id) =>
    id === task.taskId ? { status: "started", operation: "op-1" } : { status: "task_not_found" },
  ...overrides,
});
const session = {
  id: "s1",
  appName: "app",
  userId: "user",
  lastUpdateTime: 1,
  taskId: task.taskId,
};
const sessionsService = (overrides: Partial<SessionsService> = {}): SessionsService => ({
  list: async (taskId) => (taskId === task.taskId ? [session] : []),
  get: async (taskId, id) =>
    taskId === task.taskId && id === "s1"
      ? ({ ...session, state: {}, events: [] } as never)
      : undefined,
  stats: async (taskId, id) =>
    taskId === task.taskId && id === "s1"
      ? {
          events: 0,
          llmCalls: 0,
          tokens: { prompt: 0, candidates: 0, thoughts: 0, toolUsePrompt: 0, cached: 0, total: 0 },
        }
      : undefined,
  delete: async (taskId, id) => taskId === task.taskId && id === "s1",
  stop: async (taskId, id) =>
    taskId === task.taskId && id === "s1" ? "stopped" : "session_not_found",
  messages: async (taskId, id) =>
    taskId === task.taskId && id === "s1"
      ? {
          status: "ok",
          entries: (async function* () {
            yield { id: "e1", data: '{"id":"e1"}' };
            yield "idle" as const;
          })(),
        }
      : { status: "session_not_found" },
  agUi: async (taskId, id) =>
    taskId === task.taskId && id === "s1"
      ? {
          status: "ok",
          entries: (async function* () {
            yield { id: "run-started", data: '{"type":"RUN_STARTED"}' };
            yield { id: "run-ended", data: '{"type":"RUN_FINISHED"}' };
          })(),
        }
      : { status: "session_not_found" },
  ...overrides,
});
const doc = {
  documentId: "a".repeat(64),
  filename: "a.txt",
  checksum: "a".repeat(64),
  contentType: "text/plain",
};
const documentsService = (overrides: Partial<DocumentsService> = {}): DocumentsService => ({
  list: async (taskId) => (taskId === task.taskId ? [doc] : []),
  get: async (taskId, id) =>
    taskId === task.taskId && id === doc.documentId ? { ...doc, content: "hi" } : undefined,
  create: async () => ({ status: "created", document: doc }),
  delete: async (taskId, id) => taskId === task.taskId && id === doc.documentId,
  ...overrides,
});
const agentsService = (overrides: Partial<AgentsService> = {}): AgentsService => ({
  listJobs: async () => [{ name: "projects/p/locations/l/jobs/poet-agents" }],
  listAgents: async (jobName) => (jobName === "poet-agents" ? [{ name: "haiku" }] : []),
  agentCard: async (jobName, agentName) =>
    jobName === "poet-agents" && agentName === "haiku"
      ? ({ name: "haiku", url: "x" } as never)
      : undefined,
  register: async () => "operations/op-1",
  ...overrides,
});
const provider = {
  providerId: "6f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a11",
  name: "OpenAI",
  kind: "openai" as const,
  enabled: true,
  hasApiKey: true,
  apiKeyHint: "••••1234",
  createdAt: 1,
  updatedAt: 1,
};
const providersService = (overrides: Partial<ProvidersService> = {}): ProvidersService => ({
  list: async () => [provider],
  get: async (id) => (id === provider.providerId ? provider : undefined),
  create: async (input) => ({
    status: "created",
    provider: {
      ...provider,
      name: input.name,
      kind: input.kind,
      enabled: input.enabled ?? true,
      hasApiKey: input.apiKey !== undefined,
    },
  }),
  update: async (id, patch) =>
    id === provider.providerId
      ? {
          status: "updated",
          provider: {
            ...provider,
            ...(patch.name !== undefined && { name: patch.name }),
            ...(patch.kind !== undefined && { kind: patch.kind }),
            ...(patch.enabled !== undefined && { enabled: patch.enabled }),
          },
        }
      : { status: "not_found" },
  delete: async (id) => id === provider.providerId,
  fetchModels: async (input) =>
    input.providerId && input.providerId !== provider.providerId
      ? { status: "provider_not_found" }
      : {
          status: "ok",
          models: input.kind === "google" ? ["gemini-2.5-flash"] : ["gpt-4o", "gpt-4o-mini"],
        },
  ...overrides,
});
// The real A2A service over fakes: a haiku agent in poet-agents whose run succeeds at once.
const a2aService = () =>
  createA2aService(
    {
      agentsService: {
        agentCard: async (jobName, agentName) =>
          jobName === "poet-agents" && agentName === "haiku"
            ? toAgentCard(jobName, { name: "haiku", description: "Haiku" })
            : undefined,
      },
      tasksService: {
        create: async (input) => ({ status: "created", task: { ...task, ...input } }),
        run: async () => ({ status: "started", operation: "op-1", sessionId: "s1" }),
        get: async () => undefined,
      },
      sessionsStore: {
        list: async () => [],
        get: async () =>
          ({
            run: { status: "succeeded" },
            events: [
              createEvent({
                author: "haiku",
                content: { role: "model", parts: [{ text: "an old pond" }] },
              }),
            ],
          }) as never,
      },
    },
    { pollMs: 1 },
  );
const appWith = (
  overrides: Partial<TasksService> = {},
  sessionOverrides: Partial<SessionsService> = {},
  documents: Partial<DocumentsService> | null = {},
  extras: {
    agents?: Partial<AgentsService>;
    providers?: Partial<ProvidersService>;
    events?: EventsService;
    publicUrl?: string;
  } = {},
) => {
  const deps: AppDeps = {
    healthService: { check: () => ({ status: "ok" }) },
    tasksService: tasksService(overrides),
    sessionsService: sessionsService(sessionOverrides),
    ...(documents && { documentsService: documentsService(documents) }),
    agentsService: agentsService(extras.agents),
    providersService: providersService(extras.providers),
    a2aService: a2aService(),
    ...(extras.publicUrl && { publicUrl: extras.publicUrl }),
    ...(extras.events && { eventsService: extras.events }),
  };
  return createApp(deps);
};
const call = async (app: ReturnType<typeof createApp>, path: string, init?: RequestInit) => {
  const res = await app.handle(new Request(`http://localhost${path}`, init));
  return { status: res.status, body: await res.json().catch(() => null) };
};
const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

describe("GET /health", () => {
  test("answers ok from the health service", async () => {
    expect(await call(appWith(), "/health")).toEqual({ status: 200, body: { status: "ok" } });
  });

  test("a response that breaks its schema is a service bug: 502 internal_error", async () => {
    const spy = spyOn(console, "error").mockImplementation(() => {});
    const app = createApp({
      healthService: { check: () => ({ status: "down" }) as never },
      tasksService: tasksService(),
      sessionsService: sessionsService(),
      agentsService: agentsService(),
      providersService: providersService(),
      a2aService: a2aService(),
    });
    expect(await call(app, "/health")).toEqual({ status: 502, body: { error: "internal_error" } });
    spy.mockRestore();
  });
});

describe("tasks", () => {
  test("POST /tasks creates a task and trims the name and prompt", async () => {
    const res = await call(
      appWith(),
      "/tasks",
      json({ name: "  Greeting  ", prompt: "  hello  ", jobName: "my-job" }),
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: "Greeting", prompt: "hello", jobName: "my-job" });
  });

  test("POST /tasks cannot set a parent: only the A2A gateway does", async () => {
    let received: Record<string, unknown> | undefined;
    const app = appWith({
      create: async (input) => {
        received = input as never;
        return { status: "created", task: { ...task, ...input } };
      },
    });
    await call(
      app,
      "/tasks",
      json({
        name: "Task",
        prompt: "p",
        jobName: "j",
        parentTaskId: "5f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a10",
        parentSessionId: "s-1",
      }),
    );
    expect(received).toEqual({ name: "Task", prompt: "p", jobName: "j" });
  });

  test("GET /tasks returns the parent of a delegated task", async () => {
    const delegated = {
      ...task,
      parentTaskId: task.taskId,
      parentSessionId: "s-1",
      sessionCount: 2,
    };
    const res = await call(appWith({ list: async () => [delegated] }), "/tasks");
    expect(res.body).toEqual({ tasks: [delegated] });
  });

  test("POST /tasks answers 400 unknown_agent", async () => {
    const app = appWith({ create: async () => ({ status: "unknown_agent" }) });
    expect(
      await call(app, "/tasks", json({ name: "Task", prompt: "p", jobName: "j", agentName: "x" })),
    ).toEqual({
      status: 400,
      body: { error: "unknown_agent" },
    });
  });

  test("POST /tasks passes the default model and answers 400 unknown_model for an unusable one", async () => {
    const defaultModel = {
      providerId: "6f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a11",
      model: "m",
      reasoningEffort: "high",
    };
    let received: unknown;
    const created = appWith({
      create: async (input) => {
        received = input;
        return { status: "created", task: { ...task, ...input } };
      },
    });
    const body = { name: "Task", prompt: "p", jobName: "j", defaultModel };
    expect((await call(created, "/tasks", json(body))).status).toBe(201);
    expect(received).toEqual(body);
    // Without an effort the provider's own applies: no effort is filled in.
    const { reasoningEffort: _, ...withoutEffort } = defaultModel;
    const plain = { ...body, defaultModel: withoutEffort };
    expect((await call(created, "/tasks", json(plain))).status).toBe(201);
    expect(received).toEqual(plain);

    const refused = appWith({ create: async () => ({ status: "unknown_model" }) });
    expect(await call(refused, "/tasks", json(body))).toEqual({
      status: 400,
      body: { error: "unknown_model" },
    });
    expect(
      (await call(created, "/tasks", json({ ...body, defaultModel: { model: "m" } }))).status,
    ).toBe(400);
    const unknownEffort = { ...defaultModel, reasoningEffort: "turbo" };
    expect(
      (await call(created, "/tasks", json({ ...body, defaultModel: unknownEffort }))).status,
    ).toBe(400);
  });

  test("PATCH /tasks/:id sets or clears the default model and maps the statuses", async () => {
    const defaultModel = {
      providerId: "6f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a11",
      model: "m",
      reasoningEffort: "high",
    };
    let received: unknown;
    const app = appWith({
      update: async (id, patch) => {
        received = { id, patch };
        const { defaultModel } = patch;
        return { status: "updated", task: { ...task, ...(defaultModel && { defaultModel }) } };
      },
    });
    const url = `/tasks/${task.taskId.toUpperCase()}`;
    const patch = (body: unknown) => ({ ...json(body), method: "PATCH" });
    expect(await call(app, url, patch({ defaultModel }))).toEqual({
      status: 200,
      body: { ...task, defaultModel },
    });
    expect(received).toEqual({ id: task.taskId, patch: { defaultModel } });
    expect((await call(app, url, patch({ defaultModel: null }))).status).toBe(200);
    expect(received).toEqual({ id: task.taskId, patch: { defaultModel: null } });
    expect((await call(app, url, patch({}))).status).toBe(400);
    expect((await call(app, url, patch({ defaultModel: { model: "m" } }))).status).toBe(400);
    for (const [status, code] of [
      ["unknown_model", 400],
      ["task_not_found", 404],
    ] as const)
      expect(
        await call(appWith({ update: async () => ({ status }) }), url, patch({ defaultModel })),
      ).toEqual({
        status: code,
        body: { error: status },
      });
  });

  test("POST /tasks/:id/run passes the model of a message and answers 400 unknown_model", async () => {
    const model = {
      providerId: "6f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a11",
      model: "m",
      reasoningEffort: "none",
    };
    let received: unknown;
    const app = appWith({
      run: async (_id, resume) => {
        received = resume;
        return { status: "started", operation: "op-1" };
      },
    });
    const url = `/tasks/${task.taskId}/run`;
    expect((await call(app, url, json({ message: "hi", model }))).status).toBe(202);
    expect(received).toEqual({ message: "hi", model });
    expect((await call(app, url, json({ message: "hi" }))).status).toBe(202);
    expect(received).toEqual({ message: "hi" });
    const refused = appWith({ run: async () => ({ status: "unknown_model" }) });
    expect(await call(refused, url, json({ message: "hi", model }))).toEqual({
      status: 400,
      body: { error: "unknown_model" },
    });
    expect((await call(app, url, json({ message: "hi", model: { model: "m" } }))).status).toBe(400);
    const unknownEffort = { ...model, reasoningEffort: "turbo" };
    expect((await call(app, url, json({ message: "hi", model: unknownEffort }))).status).toBe(400);
    // A plain run takes a model too: the task's prompt runs on it.
    expect((await call(app, url, json({ model }))).status).toBe(202);
    expect(received).toEqual({ model });
    expect((await call(app, url, json({ mode: "workflow", model }))).status).toBe(202);
    expect(received).toEqual({ model });
    expect((await call(app, url, json({ model: unknownEffort }))).status).toBe(400);
    expect((await call(app, url, json({ sessionId: "s1", model }))).status).toBe(400);
  });

  test("a body that claims to be JSON but is not answers 400 invalid_request, not a server error", async () => {
    const res = await call(appWith(), "/tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "not json {",
    });
    expect(res).toEqual({ status: 400, body: { error: "invalid_request" } });
  });

  test("a validation failure lists where and why, without the schema or the offending value", async () => {
    const res = await call(
      appWith(),
      "/tasks",
      json({ name: "Long", prompt: "x".repeat(10_001), jobName: "my-job" }),
    );
    expect(res.status).toBe(400);
    const body = res.body as { error: string; details: Record<string, unknown>[] };
    expect(body.error).toBe("invalid_request");
    expect(body.details).toEqual([{ path: "/prompt", message: expect.any(String) }]);
    expect(JSON.stringify(body)).not.toContain("xxxxxxxxxx");
  });

  test.each([
    ["a missing name", { prompt: "p", jobName: "my-job" }],
    ["a blank name", { name: "   ", prompt: "p", jobName: "my-job" }],
    ["a blank prompt", { name: "Task", prompt: "   ", jobName: "my-job" }],
    ["a missing jobName", { name: "Task", prompt: "p" }],
    ["an invalid jobName", { name: "Task", prompt: "p", jobName: "Bad_Name" }],
    ["an invalid agentName", { name: "Task", prompt: "p", jobName: "j", agentName: "1bad" }],
  ])("POST /tasks rejects %s with 400", async (_name, body) => {
    const res = await call(appWith(), "/tasks", json(body));
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "invalid_request" });
  });

  test("GET /tasks lists tasks", async () => {
    expect(await call(appWith(), "/tasks")).toEqual({
      status: 200,
      body: { tasks: [{ ...task, sessionCount: 0 }] },
    });
  });

  test("GET /tasks/:taskId returns the task, and matches the id case-insensitively", async () => {
    expect((await call(appWith(), `/tasks/${task.taskId}`)).body).toEqual(task);
    expect((await call(appWith(), `/tasks/${task.taskId.toUpperCase()}`)).status).toBe(200);
  });

  test("GET /tasks/:taskId answers 404 task_not_found", async () => {
    expect(await call(appWith(), "/tasks/00000000-0000-4000-8000-000000000000")).toEqual({
      status: 404,
      body: { error: "task_not_found" },
    });
  });

  test("GET /tasks/:taskId rejects a malformed id with 400", async () => {
    expect((await call(appWith(), "/tasks/not-a-uuid")).status).toBe(400);
  });

  test("a failing dependency answers 502 with the short code only", async () => {
    const app = appWith({
      list: async () =>
        Promise.reject(new DependencyError("task_error", new Error("secret detail"))),
    });
    expect(await call(app, "/tasks")).toEqual({
      status: 502,
      body: { error: "task_error" },
    });
    expect(await call(app, "/tasks")).toEqual({ status: 502, body: { error: "task_error" } });
  });

  test("an unknown route answers 404", async () => {
    expect((await call(appWith(), "/nope")).status).toBe(404);
  });
});

describe("sessions of a task", () => {
  const base = `/tasks/${task.taskId}/sessions`;

  test("lists the sessions of an existing task", async () => {
    expect(await call(appWith(), base)).toEqual({ status: 200, body: { sessions: [session] } });
  });

  test("answers 404 task_not_found before touching sessions, and for any session route", async () => {
    let touched = false;
    const app = appWith(
      {},
      { list: async () => ((touched = true), []), get: async () => ((touched = true), undefined) },
    );
    const missing = "/tasks/00000000-0000-4000-8000-000000000000/sessions";
    for (const path of [missing, `${missing}/s1`])
      expect(await call(app, path)).toEqual({ status: 404, body: { error: "task_not_found" } });
    expect(touched).toBe(false);
  });

  test("matches the task id case-insensitively and gives the service the canonical id", async () => {
    const res = await call(appWith(), `/tasks/${task.taskId.toUpperCase()}/sessions`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ sessions: [session] });
  });

  test("returns a session of the task", async () => {
    const res = await call(appWith(), `${base}/s1`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: "s1", taskId: task.taskId });
  });

  test("answers 404 session_not_found", async () => {
    expect(await call(appWith(), `${base}/nope`)).toEqual({
      status: 404,
      body: { error: "session_not_found" },
    });
  });

  test("DELETE answers 204 without a body, then 404 for a missing session", async () => {
    const ok = await appWith().handle(
      new Request(`http://localhost${base}/s1`, { method: "DELETE" }),
    );
    expect(ok.status).toBe(204);
    expect(await ok.text()).toBe("");
    const missing = await call(appWith(), `${base}/nope`, { method: "DELETE" });
    expect(missing).toEqual({ status: 404, body: { error: "session_not_found" } });
  });

  test("POST stop answers 204, 404 for a missing session and 409 with no run in progress", async () => {
    const stop = (app: ReturnType<typeof createApp>, id: string) =>
      app.handle(new Request(`http://localhost${base}/${id}/stop`, { method: "POST" }));
    const ok = await stop(appWith(), "s1");
    expect(ok.status).toBe(204);
    expect(await ok.text()).toBe("");
    expect(await call(appWith(), `${base}/nope/stop`, { method: "POST" })).toEqual({
      status: 404,
      body: { error: "session_not_found" },
    });
    const idle = appWith({}, { stop: async () => "run_not_in_progress" });
    expect(await call(idle, `${base}/s1/stop`, { method: "POST" })).toEqual({
      status: 409,
      body: { error: "run_not_in_progress" },
    });
  });

  test.each(["/tasks/not-a-uuid/sessions", `/tasks/not-a-uuid/sessions/s1`])(
    "rejects a malformed task id on %s with 400",
    async (path) => {
      expect((await call(appWith(), path)).status).toBe(400);
    },
  );

  test("the guard does not leak to the task routes", async () => {
    expect((await call(appWith(), "/tasks")).status).toBe(200);
  });

  test("a failing sessions dependency answers 502 with the short code", async () => {
    const app = appWith(
      {},
      {
        list: async () => Promise.reject(new DependencyError("session_error", new Error("x"))),
      },
    );
    expect(await call(app, base)).toEqual({ status: 502, body: { error: "session_error" } });
  });
});

describe("DELETE /tasks/:taskId", () => {
  test("a task with too many sub-tasks answers 409 too_many_subtasks", async () => {
    const app = appWith({ delete: async () => "too_many_subtasks" });
    expect(await call(app, `/tasks/${task.taskId}`, { method: "DELETE" })).toEqual({
      status: 409,
      body: { error: "too_many_subtasks" },
    });
  });

  test("answers 204 without a body, then 404 task_not_found", async () => {
    const ok = await appWith().handle(
      new Request(`http://localhost/tasks/${task.taskId}`, { method: "DELETE" }),
    );
    expect(ok.status).toBe(204);
    expect(await ok.text()).toBe("");
    const missing = await call(appWith(), "/tasks/00000000-0000-4000-8000-000000000000", {
      method: "DELETE",
    });
    expect(missing).toEqual({ status: 404, body: { error: "task_not_found" } });
  });

  test("rejects a malformed id with 400", async () => {
    expect((await call(appWith(), "/tasks/nope", { method: "DELETE" })).status).toBe(400);
  });
});

describe("documents of a task", () => {
  const base = `/tasks/${task.taskId}/documents`;
  const upload = (file?: File, headers?: Record<string, string>): RequestInit => {
    const form = new FormData();
    if (file) form.set("file", file);
    return { method: "POST", body: form, headers };
  };
  const txt = new File(["hi"], "a.txt", { type: "text/plain" });

  test("lists, gets and deletes a document of the task", async () => {
    expect(await call(appWith(), base)).toEqual({
      status: 200,
      body: { documents: [doc] },
    });
    expect((await call(appWith(), `${base}/${doc.documentId}`)).body).toMatchObject({
      content: "hi",
    });
    const gone = await appWith().handle(
      new Request(`http://localhost${base}/${doc.documentId}`, { method: "DELETE" }),
    );
    expect(gone.status).toBe(204);
  });

  test("answers 404 document_not_found and 400 for a malformed document id", async () => {
    const missing = `${base}/${"b".repeat(64)}`;
    expect(await call(appWith(), missing)).toEqual({
      status: 404,
      body: { error: "document_not_found" },
    });
    expect((await call(appWith(), `${base}/not-a-hash`)).status).toBe(400);
  });

  test("answers 404 task_not_found for an unknown task", async () => {
    expect(await call(appWith(), "/tasks/00000000-0000-4000-8000-000000000000/documents")).toEqual({
      status: 404,
      body: { error: "task_not_found" },
    });
  });

  test("answers 501 not_supported on every route when the extract service is not configured, even for an unknown task", async () => {
    const app = appWith({}, {}, null);
    const unknown = "/tasks/00000000-0000-4000-8000-000000000000/documents";
    for (const path of [base, unknown, `${base}/${doc.documentId}`])
      expect(await call(app, path)).toEqual({ status: 501, body: { error: "not_supported" } });
    expect((await call(app, base, upload(txt))).status).toBe(501);
  });

  test("POST creates a document from the multipart file", async () => {
    const res = await call(appWith(), base, upload(txt));
    expect(res).toEqual({ status: 201, body: doc });
  });

  test("POST without a file answers 400 file_required", async () => {
    expect(await call(appWith(), base, upload())).toEqual({
      status: 400,
      body: { error: "file_required" },
    });
  });

  test.each([
    ["document_too_large", 413],
    ["extraction_failed", 422],
  ] as const)("POST maps %s to %i", async (status, code) => {
    const app = appWith({}, {}, { create: async () => ({ status }) });
    expect(await call(app, base, upload(txt))).toEqual({ status: code, body: { error: status } });
  });

  test("POST refuses an upload that declares more than 25 MiB with 413 file_too_large", async () => {
    const res = await call(
      appWith(),
      base,
      upload(txt, { "content-length": String(26 * 1024 * 1024) }),
    );
    expect(res).toEqual({ status: 413, body: { error: "file_too_large" } });
  });

  test("a failing documents dependency answers 502 with the short code", async () => {
    const app = appWith(
      {},
      {},
      {
        list: async () => Promise.reject(new DependencyError("document_error", new Error("x"))),
      },
    );
    expect(await call(app, base)).toEqual({ status: 502, body: { error: "document_error" } });
  });
});

describe("POST /tasks/:taskId/run", () => {
  const run = (taskId: string, body?: BodyInit, contentType = "application/json") =>
    call(appWith(), `/tasks/${taskId}/run`, {
      method: "POST",
      headers: body === undefined ? {} : { "content-type": contentType },
      body,
    });

  test("starts a run without a body and answers 202 with the operation", async () => {
    expect(await run(task.taskId)).toEqual({ status: 202, body: { operation: "op-1" } });
  });

  test("a body that is not JSON is 400 invalid_request and starts nothing", async () => {
    expect(await run(task.taskId, "not json {")).toEqual({
      status: 400,
      body: { error: "invalid_request" },
    });
  });

  test("an empty body is a plain run", async () => {
    expect((await run(task.taskId, "")).status).toBe(202);
  });

  test("a resume passes the session id and the trimmed message to the service", async () => {
    let seen: unknown;
    const app = appWith({
      run: async (_id, resume) => ((seen = resume), { status: "started", operation: "op-2" }),
    });
    const res = await call(
      app,
      `/tasks/${task.taskId.toUpperCase()}/run`,
      json({ sessionId: "s1", message: "  answer  " }),
    );
    expect(res).toEqual({ status: 202, body: { operation: "op-2" } });
    expect(seen).toEqual({ sessionId: "s1", message: "answer" });
  });

  test("a message without sessionId starts a new session and returns its session id", async () => {
    let seen: unknown;
    const app = appWith({
      run: async (_id, resume) => (
        (seen = resume),
        { status: "started", operation: "op-3", sessionId: "s-new" }
      ),
    });
    const res = await call(
      app,
      `/tasks/${task.taskId.toUpperCase()}/run`,
      json({ message: "  start from message  " }),
    );
    expect(res).toEqual({ status: 202, body: { operation: "op-3", sessionId: "s-new" } });
    expect(seen).toEqual({ message: "start from message" });
  });

  test.each([
    ["a blank message", { sessionId: "s1", message: "  " }],
    ["a blank new-session message", { message: "  " }],
    ["an empty object", {}],
    ["a missing message", { sessionId: "s1" }],
    ["an empty session id", { sessionId: "", message: "m" }],
  ])("a resume with %s is 400 invalid_resume and starts nothing", async (_name, body) => {
    let started = false;
    const app = appWith({
      run: async () => ((started = true), { status: "started", operation: "x" }),
    });
    const res = await call(app, `/tasks/${task.taskId}/run`, json(body));
    expect(res).toEqual({
      status: 400,
      body: { success: false, error: "invalid_resume" },
    });
    expect(started).toBe(false);
  });

  test.each([
    ["task_not_found", 404],
    ["session_not_found", 404],
    ["task_not_executable", 409],
    ["run_in_progress", 409],
    ["message_pending", 409],
    ["quick_unavailable", 409],
    ["too_many_quick_runs", 429],
  ] as const)("maps the status %s to %i", async (status, code) => {
    const app = appWith({ run: async () => ({ status }) });
    expect(await call(app, `/tasks/${task.taskId}/run`, { method: "POST" })).toEqual({
      status: code,
      body: { error: status },
    });
  });

  test("passes the mode from the body and runs in the background, so a quick run answers at once", async () => {
    const seen: { resume?: unknown; mode?: unknown; options?: unknown }[] = [];
    const okApp = appWith({
      run: async (_id, resume, mode, options) => (
        seen.push({ resume, mode, options }),
        { status: "started", operation: "service", sessionId: "s-quick" }
      ),
    });
    expect(
      await call(
        okApp,
        `/tasks/${task.taskId}/run`,
        json({ message: "fast reply", mode: "quick" }),
      ),
    ).toEqual({ status: 202, body: { operation: "service", sessionId: "s-quick" } });
    expect(await call(okApp, `/tasks/${task.taskId}/run`, json({ mode: "quick" }))).toMatchObject({
      status: 202,
    });
    expect(seen).toEqual([
      { resume: { message: "fast reply" }, mode: "quick", options: { background: true } },
      { resume: undefined, mode: "quick", options: { background: true } },
    ]);
  });

  test("an invalid mode is 400 invalid_mode", async () => {
    const app = appWith({ run: async () => ({ status: "started", operation: "x" }) });
    for (const body of [{ mode: "invalid" }, { message: "m", mode: "invalid" }]) {
      expect(await call(app, `/tasks/${task.taskId}/run`, json(body))).toEqual({
        status: 400,
        body: { success: false, error: "invalid_mode" },
      });
    }
  });

  test("a mode in the query string is 400 invalid_request and starts nothing, not a silent workflow run", async () => {
    let started = false;
    const app = appWith({
      run: async () => ((started = true), { status: "started", operation: "x" }),
    });
    expect(await call(app, `/tasks/${task.taskId}/run?mode=quick`, { method: "POST" })).toEqual({
      status: 400,
      body: { error: "invalid_request" },
    });
    expect(started).toBe(false);
  });

  test("rejects a malformed task id with 400", async () => {
    expect((await run("not-a-uuid")).status).toBe(400);
  });
});

describe("session stats and messages", () => {
  const base = `/tasks/${task.taskId}/sessions`;

  test("GET stats answers with the totals, or 404 session_not_found", async () => {
    expect((await call(appWith(), `${base}/s1/stats`)).body).toMatchObject({
      events: 0,
      llmCalls: 0,
    });
    expect(await call(appWith(), `${base}/nope/stats`)).toEqual({
      status: 404,
      body: { error: "session_not_found" },
    });
  });

  test("GET messages streams the events as Server-Sent Events, with a keepalive event first and when idle", async () => {
    const res = await appWith().handle(new Request(`http://localhost${base}/s1/messages`));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    expect(await res.text()).toBe(
      'event: keepalive\ndata: \n\nid: e1\ndata: {"id":"e1"}\n\nevent: keepalive\ndata: \n\n',
    );
  });

  test("GET messages answers 404 session_not_found, and 404 task_not_found for an unknown task", async () => {
    expect(await call(appWith(), `${base}/nope/messages`)).toEqual({
      status: 404,
      body: { error: "session_not_found" },
    });
    expect(
      await call(appWith(), "/tasks/00000000-0000-4000-8000-000000000000/sessions/s1/messages"),
    ).toEqual({ status: 404, body: { error: "task_not_found" } });
  });

  test("GET ag-ui streams AG-UI events as Server-Sent Events and ends after the terminal event", async () => {
    const res = await appWith().handle(new Request(`http://localhost${base}/s1/ag-ui`));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    expect(await res.text()).toBe(
      'event: keepalive\ndata: \n\nid: run-started\ndata: {"type":"RUN_STARTED"}\n\nid: run-ended\ndata: {"type":"RUN_FINISHED"}\n\n',
    );
  });

  test("GET ag-ui answers 404 session_not_found, and 404 task_not_found for an unknown task", async () => {
    expect(await call(appWith(), `${base}/nope/ag-ui`)).toEqual({
      status: 404,
      body: { error: "session_not_found" },
    });
    expect(
      await call(appWith(), "/tasks/00000000-0000-4000-8000-000000000000/sessions/s1/ag-ui"),
    ).toEqual({ status: 404, body: { error: "task_not_found" } });
  });

  test("a client that disconnects aborts the feed", async () => {
    let aborted = false;
    const app = appWith(
      {},
      {
        messages: async (_t, _s, { signal }) => {
          signal.addEventListener("abort", () => (aborted = true), { once: true });
          return {
            status: "ok",
            entries: (async function* () {
              yield { id: "e1", data: "x" };
              await new Promise(() => {});
            })(),
          };
        },
      },
    );
    const client = new AbortController();
    const res = await app.handle(
      new Request(`http://localhost${base}/s1/messages`, { signal: client.signal }),
    );
    await res.body!.getReader().read();
    client.abort();
    expect(aborted).toBe(true);
  });
});

describe("jobs and agents", () => {
  test("GET /jobs lists the jobs", async () => {
    expect(await call(appWith(), "/jobs")).toEqual({
      status: 200,
      body: {
        jobs: [{ name: "projects/p/locations/l/jobs/poet-agents" }],
      },
    });
  });

  test("GET /jobs/:jobName/agents lists the registered agents", async () => {
    expect(await call(appWith(), "/jobs/poet-agents/agents")).toEqual({
      status: 200,
      body: { agents: [{ name: "haiku" }] },
    });
  });

  test("GET an agent card, or 404 agent_not_found", async () => {
    expect((await call(appWith(), "/jobs/poet-agents/agents/haiku/card")).body).toMatchObject({
      name: "haiku",
    });
    expect(await call(appWith(), "/jobs/poet-agents/agents/ghost/card")).toEqual({
      status: 404,
      body: { error: "agent_not_found" },
    });
  });

  test("POST register answers 202 with the operation", async () => {
    expect(await call(appWith(), "/jobs/poet-agents/register", { method: "POST" })).toEqual({
      status: 202,
      body: { operation: "operations/op-1" },
    });
  });

  test("a cross-site POST is refused before the handler runs", async () => {
    const res = await appWith().handle(
      new Request("http://localhost/jobs/poet-agents/register", {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site" },
      }),
    );
    expect(res.status).toBe(403);
  });

  test("POST register answers 400 unknown_job for a job that is not allowed", async () => {
    const app = appWith({}, {}, {}, { agents: { register: async () => undefined } });
    expect(await call(app, "/jobs/other-job/register", { method: "POST" })).toEqual({
      status: 400,
      body: { error: "unknown_job" },
    });
  });

  test.each([["/jobs/Bad_Name/agents"], ["/jobs/poet-agents/agents/1bad/card"]])(
    "rejects an invalid name in %s with 400",
    async (path) => {
      expect((await call(appWith(), path)).status).toBe(400);
    },
  );

  test("a failing job or registry call answers 502 with the short code", async () => {
    const jobs = appWith(
      {},
      {},
      {},
      {
        agents: {
          listJobs: async () => Promise.reject(new DependencyError("job_error", new Error("x"))),
        },
      },
    );
    expect(await call(jobs, "/jobs")).toEqual({ status: 502, body: { error: "job_error" } });
    const agents = appWith(
      {},
      {},
      {},
      {
        agents: {
          listAgents: async () =>
            Promise.reject(new DependencyError("agents_error", new Error("x"))),
        },
      },
    );
    expect(await call(agents, "/jobs/poet-agents/agents")).toEqual({
      status: 502,
      body: { error: "agents_error" },
    });
  });
});

describe("GET /events", () => {
  const eventsService = (): EventsService => ({
    stream: async () =>
      (async function* () {
        yield { id: "e1", data: '{"type":"task.created"}' };
        yield "idle" as const;
      })(),
  });

  test("answers 501 not_supported without a platform event stream", async () => {
    expect(await call(appWith(), "/events")).toEqual({
      status: 501,
      body: { error: "not_supported" },
    });
  });

  test("streams the platform events as Server-Sent Events", async () => {
    const res = await appWith({}, {}, {}, { events: eventsService() }).handle(
      new Request("http://localhost/events"),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    expect(await res.text()).toBe(
      'event: keepalive\ndata: \n\nid: e1\ndata: {"type":"task.created"}\n\nevent: keepalive\ndata: \n\n',
    );
  });

  test("a client that disconnects aborts the feed", async () => {
    let aborted = false;
    const events: EventsService = {
      stream: async ({ signal }) => {
        signal.addEventListener("abort", () => (aborted = true), { once: true });
        return (async function* () {
          yield { id: "e1", data: "x" };
          await new Promise(() => {});
        })();
      },
    };
    const client = new AbortController();
    const res = await appWith({}, {}, {}, { events }).handle(
      new Request("http://localhost/events", { signal: client.signal }),
    );
    await res.body!.getReader().read();
    client.abort();
    expect(aborted).toBe(true);
  });
});

describe("A2A gateway", () => {
  const card = "/a2a/poet-agents/haiku/.well-known/agent-card.json";
  const rpc = (method: string, params: unknown = {}) =>
    json({ jsonrpc: "2.0", id: 1, method, params });

  test("serves the Agent Card with every required field and the endpoint of the request", async () => {
    const res = await call(appWith(), card);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name: "haiku",
      description: "Haiku",
      url: "http://localhost/a2a/poet-agents/haiku",
      protocolVersion: "0.3.0",
      version: "1.0.0",
      capabilities: { streaming: false },
      defaultInputModes: ["text/plain"],
      defaultOutputModes: ["text/plain"],
      skills: [expect.objectContaining({ id: "haiku" })],
    });
  });

  test("builds the endpoint from PUBLIC_URL when it is set", async () => {
    const res = await call(appWith({}, {}, {}, { publicUrl: "https://stage.example.com" }), card);
    expect(res.body).toMatchObject({ url: "https://stage.example.com/a2a/poet-agents/haiku" });
  });

  test("an agent that is not registered has no card and no endpoint: 404 agent_not_found", async () => {
    const missing = { status: 404, body: { error: "agent_not_found" } };
    expect(await call(appWith(), "/a2a/poet-agents/ghost/.well-known/agent-card.json")).toEqual(
      missing,
    );
    expect(await call(appWith(), "/a2a/poet-agents/ghost", rpc("message/send"))).toEqual(missing);
  });

  test("message/send runs the agent and answers with the completed task", async () => {
    const message = {
      kind: "message",
      messageId: "m-1",
      role: "user",
      parts: [{ kind: "text", text: "a haiku about a pond" }],
    };
    const res = await call(
      appWith(),
      "/a2a/poet-agents/haiku",
      rpc("message/send", { message, configuration: { blocking: true } }),
    );
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: {
        kind: "task",
        status: { state: "completed" },
        artifacts: [{ parts: [{ kind: "text", text: "an old pond" }] }],
      },
    });
  });

  test("message/stream is refused as plain JSON, not streamed", async () => {
    const res = await call(appWith(), "/a2a/poet-agents/haiku", rpc("message/stream"));
    expect(res).toMatchObject({ status: 200, body: { error: { code: -32004 } } });
  });

  test("message/send lifts the server's idle timeout for the request, so a long run is not reset", async () => {
    const app = appWith();
    const timeout = mock((..._args: unknown[]) => {});
    (app as unknown as { server: unknown }).server = { timeout };
    await call(
      app,
      "/a2a/poet-agents/haiku",
      rpc("message/send", {
        message: {
          kind: "message",
          messageId: "m",
          role: "user",
          parts: [{ kind: "text", text: "hi" }],
        },
        configuration: { blocking: true },
      }),
    );
    expect(timeout).toHaveBeenCalledTimes(1);
    expect(timeout.mock.calls[0]?.[1]).toBe(255);
  });

  test("a body over 64 KiB is refused: 413 payload_too_large", async () => {
    const res = await call(appWith(), "/a2a/poet-agents/haiku", {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": String(64 * 1024 + 1) },
      body: "{}",
    });
    expect(res).toEqual({ status: 413, body: { error: "payload_too_large" } });
  });
});

describe("providers", () => {
  test("GET /providers lists configured providers", async () => {
    expect(await call(appWith(), "/providers")).toEqual({
      status: 200,
      body: { providers: [provider] },
    });
  });

  test("GET /providers/:providerId returns 200, 404 when missing, and 400 on invalid UUID", async () => {
    expect(await call(appWith(), `/providers/${provider.providerId.toUpperCase()}`)).toEqual({
      status: 200,
      body: provider,
    });
    expect(await call(appWith(), `/providers/${task.taskId}`)).toEqual({
      status: 404,
      body: { error: "provider_not_found" },
    });
    expect((await call(appWith(), "/providers/not-a-uuid")).status).toBe(400);
  });

  test("POST /providers creates a provider or maps invalid_base_url to 400", async () => {
    const created = await call(
      appWith(),
      "/providers",
      json({ name: "Google", kind: "google", apiKey: "AIza-1234" }),
    );
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: "Google", kind: "google", hasApiKey: true });

    const invalid = await call(
      appWith({}, {}, {}, { providers: { create: async () => ({ status: "invalid_base_url" }) } }),
      "/providers",
      json({ name: "Bad", kind: "openai", baseUrl: "ftp://bad" }),
    );
    expect(invalid).toEqual({ status: 400, body: { error: "invalid_base_url" } });
    expect((await call(appWith(), "/providers", json({ name: "  ", kind: "openai" }))).status).toBe(
      400,
    );
  });

  test("PATCH /providers/:providerId returns 200, 400 on invalid_base_url, and 404 when missing", async () => {
    const patch = (body: unknown) => ({
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(
      await call(appWith(), `/providers/${provider.providerId}`, patch({ name: "Renamed" })),
    ).toEqual({
      status: 200,
      body: { ...provider, name: "Renamed" },
    });
    expect(await call(appWith(), `/providers/${task.taskId}`, patch({ name: "Missing" }))).toEqual({
      status: 404,
      body: { error: "provider_not_found" },
    });
    expect(
      await call(
        appWith(
          {},
          {},
          {},
          { providers: { update: async () => ({ status: "invalid_base_url" }) } },
        ),
        `/providers/${provider.providerId}`,
        patch({ baseUrl: "not-a-url" }),
      ),
    ).toEqual({ status: 400, body: { error: "invalid_base_url" } });
  });

  test("DELETE /providers/:providerId returns 204 or 404 when missing", async () => {
    const res = await appWith().handle(
      new Request(`http://localhost/providers/${provider.providerId}`, { method: "DELETE" }),
    );
    expect(res.status).toBe(204);
    expect(await call(appWith(), `/providers/${task.taskId}`, { method: "DELETE" })).toEqual({
      status: 404,
      body: { error: "provider_not_found" },
    });
  });

  test("maps DependencyError('provider_error') to 502", async () => {
    const spy = spyOn(console, "error").mockImplementation(() => {});
    const res = await call(
      appWith(
        {},
        {},
        {},
        {
          providers: {
            list: async () => {
              throw new DependencyError("provider_error", new Error("firestore down"));
            },
          },
        },
      ),
      "/providers",
    );
    expect(res).toEqual({ status: 502, body: { error: "provider_error" } });
    spy.mockRestore();
  });

  test("POST /providers/models fetches models or maps status codes", async () => {
    expect(
      await call(appWith(), "/providers/models", json({ kind: "openai", apiKey: "sk-1234" })),
    ).toEqual({ status: 200, body: { models: ["gpt-4o", "gpt-4o-mini"] } });

    expect(
      await call(appWith(), "/providers/models", json({ kind: "openai", providerId: task.taskId })),
    ).toEqual({ status: 404, body: { error: "provider_not_found" } });

    expect(
      await call(
        appWith(
          {},
          {},
          {},
          { providers: { fetchModels: async () => ({ status: "api_key_required" }) } },
        ),
        "/providers/models",
        json({ kind: "google" }),
      ),
    ).toEqual({ status: 400, body: { error: "api_key_required" } });

    expect(
      (
        await call(
          appWith(),
          "/providers/models",
          json({ kind: "openai", apiKey: "sk-bad\r\nheader" }),
        )
      ).status,
    ).toBe(400);
  });
});
