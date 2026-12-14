import { Elysia, t } from "elysia";

import { doc, errors } from "../../../http/openapi";
import { KEEPALIVE_MS, toSse } from "../../../utils/sse";
import { tasksGuard } from "../tasks-guard";
import type { TasksService } from "../tasks-service";
import { SessionsModel } from "./sessions-model";
import type { MessageStream, SessionsService } from "./sessions-service";

const tag = "Sessions";

export type SessionsControllerDeps = {
  tasksService: Pick<TasksService, "get">;
  sessionsService: SessionsService;
};

type OpenFeed = (options: { signal: AbortSignal; idleMs: number }) => Promise<MessageStream>;

// Serves a session feed as Server-Sent Events until the client disconnects; returns the status
// when there is no such session, before anything is sent.
async function* streamFeed(request: Request, open: OpenFeed) {
  const controller = new AbortController();
  // A disconnect aborts the feed at once, which also unsubscribes from Pub/Sub.
  request.signal.addEventListener("abort", () => controller.abort(), { once: true });
  const result = await open({ signal: controller.signal, idleMs: KEEPALIVE_MS });
  if (result.status !== "ok") return result.status;
  try {
    // Elysia sends the response headers with the first chunk, so say something at once: a stream with
    // nothing to replay would otherwise hold the response (and a browser's `onopen`) until the first idle tick.
    yield toSse("idle");
    for await (const entry of result.entries) yield toSse(entry);
  } finally {
    controller.abort();
  }
}

// Mounted under /tasks: the sessions of a task. tasksGuard has already checked the task exists.
export const sessionsController = ({ tasksService, sessionsService }: SessionsControllerDeps) =>
  new Elysia({ prefix: "/:taskId/sessions" })
    .use(tasksGuard(tasksService))
    .get("", async ({ task }) => ({ sessions: await sessionsService.list(task.taskId) }), {
      params: SessionsModel.taskParams,
      ...doc(tag, "List the sessions of a task", {
        200: {
          description: "The sessions.",
          schema: t.Object({ sessions: t.Array(SessionsModel.summary) }),
        },
        400: errors.invalid,
        404: errors.taskNotFound,
        502: errors.dependency,
      }),
    })
    .get(
      "/:sessionId",
      async ({ task, params, status }) =>
        (await sessionsService.get(task.taskId, params.sessionId)) ??
        status(404, { error: "session_not_found" }),
      {
        params: SessionsModel.params,
        ...doc(tag, "Get a session with its state and events", {
          200: {
            description: "The session: its summary plus `state` and the ordered `events`.",
            schema: t.Object({}, { additionalProperties: true }),
          },
          400: errors.invalid,
          404: "No such task or session (`task_not_found`, `session_not_found`).",
          502: errors.dependency,
        }),
      },
    )
    .get(
      "/:sessionId/stats",
      async ({ task, params, status }) =>
        (await sessionsService.stats(task.taskId, params.sessionId)) ??
        status(404, { error: "session_not_found" }),
      {
        params: SessionsModel.params,
        ...doc(tag, "Get the model usage of a session", {
          200: { description: "Event, model call and token totals.", schema: SessionsModel.stats },
          400: errors.invalid,
          404: "No such task or session (`task_not_found`, `session_not_found`).",
          502: errors.dependency,
        }),
      },
    )
    .post(
      "/:sessionId/stop",
      async ({ task, params, status }) => {
        const result = await sessionsService.stop(task.taskId, params.sessionId);
        if (result === "stopped") return status(204, undefined);
        return status(result === "session_not_found" ? 404 : 409, { error: result });
      },
      {
        params: SessionsModel.params,
        ...doc(tag, "Stop the run in progress of a session", {
          204: "Stopped: the run is recorded as failed with the error `Stopped by the user`, and the agent aborts within seconds.",
          400: errors.invalid,
          404: "No such task or session (`task_not_found`, `session_not_found`).",
          409: "The session has no run in progress (`run_not_in_progress`).",
          502: errors.dependency,
        }),
      },
    )
    .get(
      "/:sessionId/messages",
      async function* ({ task, params, request, status }) {
        const failed = yield* streamFeed(request, (options) =>
          sessionsService.messages(task.taskId, params.sessionId, options),
        );
        if (failed) return status(404, { error: failed });
      },
      {
        params: SessionsModel.params,
        ...doc(tag, "Stream the events of a session", {
          200: {
            description:
              "Server-Sent Events: the stored events first, then live ones, each with its id; a `keepalive` event every 5 seconds when idle.",
            schema: t.String(),
            contentType: "text/event-stream",
          },
          400: errors.invalid,
          404: "No such task or session (`task_not_found`, `session_not_found`).",
          502: errors.dependency,
        }),
      },
    )
    .get(
      "/:sessionId/ag-ui",
      async function* ({ task, params, request, status }) {
        const failed = yield* streamFeed(request, (options) =>
          sessionsService.agUi(task.taskId, params.sessionId, options),
        );
        if (failed) return status(404, { error: failed });
      },
      {
        params: SessionsModel.params,
        ...doc(tag, "Stream a session as AG-UI events", {
          200: {
            description:
              "Server-Sent Events, each `data:` one AG-UI event as JSON: `RUN_STARTED`, the session's text, tool calls and tool results, then `RUN_FINISHED` or `RUN_ERROR` once the run has ended, after which the stream closes. A `keepalive` event every 5 seconds when idle.",
            schema: t.String(),
            contentType: "text/event-stream",
          },
          400: errors.invalid,
          404: "No such task or session (`task_not_found`, `session_not_found`).",
          502: errors.dependency,
        }),
      },
    )
    .delete(
      "/:sessionId",
      async ({ task, params, status }) =>
        (await sessionsService.delete(task.taskId, params.sessionId))
          ? status(204, undefined)
          : status(404, { error: "session_not_found" }),
      {
        params: SessionsModel.params,
        ...doc(tag, "Delete a session", {
          204: "Deleted.",
          400: errors.invalid,
          404: "No such task or session (`task_not_found`, `session_not_found`).",
          502: errors.dependency,
        }),
      },
    );
