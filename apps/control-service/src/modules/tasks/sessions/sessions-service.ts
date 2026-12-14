import { EventType, type AGUIEvent } from "@ag-ui/core";
import type { Event } from "@google/adk";

import { DependencyError, guard } from "../../../errors";
import type { SessionEventStream } from "../../../platform/session-event-stream";
import { createEventFeed, type FeedEntry } from "../../../utils/event-feed";
import { createAgUiMapper } from "./sessions-ag-ui";
import { sessionStats, type SessionStats } from "./sessions-stats";
import type { SessionSummary, SessionsStore } from "./sessions-store";

const noop = () => {};
// A client that stalls must not grow the queue without bound.
const MAX_QUEUED = 10_000;

export type SessionsServiceDeps = {
  sessionsStore: SessionsStore;
  // Undefined when PUBSUB_TOPIC is not set: messages then serve only the stored events.
  sessionEventStream?: SessionEventStream;
};

type Session = NonNullable<Awaited<ReturnType<SessionsStore["get"]>>>;

export type MessageStream =
  | { status: "ok"; entries: AsyncIterable<FeedEntry> }
  | { status: "session_not_found" };

// Operations on the sessions of a task, which the caller has already checked exists.
// Expected outcomes are statuses; a failing dependency throws a DependencyError.
export type SessionsService = {
  list: (taskId: string) => Promise<SessionSummary[]>;
  get: (taskId: string, sessionId: string) => Promise<Session | undefined>;
  stats: (taskId: string, sessionId: string) => Promise<SessionStats | undefined>;
  // False when there was no such session in the task.
  delete: (taskId: string, sessionId: string) => Promise<boolean>;
  // Stops the session's run in progress, wherever it runs: it is recorded as stopped at once, and
  // the run aborts within seconds.
  stop: (
    taskId: string,
    sessionId: string,
  ) => Promise<"stopped" | "run_not_in_progress" | "session_not_found">;
  // The events of a session: the stored ones first, then the live ones, each id once, until
  // the signal aborts. `idleMs` sets how often "idle" is reported.
  messages: (
    taskId: string,
    sessionId: string,
    options: { signal: AbortSignal; idleMs: number },
  ) => Promise<MessageStream>;
  // The same session as AG-UI events: RUN_STARTED, the mapped events, then RUN_FINISHED or RUN_ERROR
  // once the recorded run has ended. A session with no run stays open until the signal aborts.
  agUi: (
    taskId: string,
    sessionId: string,
    options: { signal: AbortSignal; idleMs: number },
  ) => Promise<MessageStream>;
};

// With no run recorded, a session that only holds the user's message is about to start one; one the
// agent already answered is history, and must not look like a run in progress.
const noRunStatus = (session: Session) =>
  session.events.every((event) => event.author === "user") ? "pending" : "idle";

const toEntry = (id: string, event: AGUIEvent): FeedEntry => ({ id, data: JSON.stringify(event) });

export const createSessionsService = ({
  sessionsStore,
  sessionEventStream,
}: SessionsServiceDeps): SessionsService => {
  const readSession = (taskId: string, sessionId: string) =>
    guard("session_error", () => sessionsStore.get(taskId, sessionId));

  const messages: SessionsService["messages"] = async (taskId, sessionId, { signal, idleMs }) => {
    const feed = createEventFeed({
      signal,
      idleMs,
      maxQueued: MAX_QUEUED,
    });
    let unsubscribe = noop;
    try {
      // Subscribe before reading history so no event falls in the gap.
      unsubscribe = (await sessionEventStream?.(taskId, sessionId, feed.push)) ?? unsubscribe;
      const session = await sessionsStore.get(taskId, sessionId);
      if (!session) {
        unsubscribe();
        return { status: "session_not_found" };
      }
      feed.prepend(session.events.map((event) => ({ id: event.id, data: JSON.stringify(event) })));
      if (signal.aborted) unsubscribe();
      else signal.addEventListener("abort", unsubscribe, { once: true });
      return { status: "ok", entries: feed.entries };
    } catch (err) {
      unsubscribe();
      throw new DependencyError("events_error", err);
    }
  };

  const agUi: SessionsService["agUi"] = async (taskId, sessionId, options) => {
    const session = await readSession(taskId, sessionId);
    if (!session) return { status: "session_not_found" };
    const mapper = createAgUiMapper();
    // The run id is fixed here; the terminal event reuses it, whatever run is recorded by then.
    const runId = session.run ? `${sessionId}:${session.run.startedAt}` : sessionId;
    // The client tells runs apart by `startedAt`: the run id is the session's until a run is recorded.
    const started = toEntry("run-started", {
      type: EventType.RUN_STARTED,
      threadId: sessionId,
      runId,
      timestamp: session.run?.startedAt,
      metadata: {
        status: session.run?.status ?? noRunStatus(session),
        startedAt: session.run?.startedAt,
      },
    });
    const finished = (run: { status: string; startedAt?: number; error?: string }) => {
      const base = { metadata: { startedAt: run.startedAt } };
      return toEntry(
        "run-ended",
        run.status === "failed"
          ? { type: EventType.RUN_ERROR, message: run.error ?? "The run failed", ...base }
          : { type: EventType.RUN_FINISHED, threadId: sessionId, runId, ...base },
      );
    };
    const mapped = (events: Event[]): FeedEntry[] =>
      events.flatMap((event) =>
        mapper.map(event).map((agUiEvent, n) => toEntry(`${event.id}:${n}`, agUiEvent)),
      );

    if (session.run && session.run.status !== "running") {
      const { run } = session;
      return {
        status: "ok",
        entries: (async function* () {
          yield started;
          yield* mapped(session.events);
          yield finished(run);
        })(),
      };
    }

    const live = await messages(taskId, sessionId, options);
    if (live.status !== "ok") return live;
    return {
      status: "ok",
      entries: (async function* () {
        yield started;
        for await (const entry of live.entries) {
          if (entry !== "idle") {
            try {
              yield* mapped([JSON.parse(entry.data) as Event]);
            } catch {
              // A payload that is not an event is skipped; the stored events still cover it.
            }
            continue;
          }
          // The event feed has no end-of-run marker: the recorded run says when the stream is done.
          const current = await readSession(taskId, sessionId);
          if (current?.run && current.run.status !== "running") {
            yield* mapped(current.events);
            yield finished(current.run);
            return;
          }
          // Without PUBSUB_TOPIC nothing is pushed, so the stored events are the live tail.
          yield* mapped(current?.events ?? []);
          yield entry;
        }
      })(),
    };
  };

  return {
    list: (taskId) => guard("session_error", () => sessionsStore.list(taskId)),
    get: readSession,
    stats: (taskId, sessionId) =>
      guard("session_error", async () => {
        const session = await sessionsStore.get(taskId, sessionId);
        return session && sessionStats(session);
      }),
    delete: (taskId, sessionId) =>
      guard("session_error", () => sessionsStore.delete(taskId, sessionId)),
    stop: (taskId, sessionId) =>
      guard("session_error", async () => {
        const stopped = await sessionsStore.stopRun(taskId, sessionId);
        if (stopped === undefined) return "session_not_found";
        return stopped ? "stopped" : "run_not_in_progress";
      }),
    messages,
    agUi,
  };
};
