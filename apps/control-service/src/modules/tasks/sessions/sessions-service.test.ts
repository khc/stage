import { describe, expect, mock, test } from "bun:test";

import { DependencyError } from "../../../errors";
import type { SessionEventStream, StreamListener } from "../../../platform/session-event-stream";
import type { FeedEntry } from "../../../utils/event-feed";
import { createSessionsService } from "./sessions-service";
import type { SessionsStore } from "./sessions-store";

const stored = [
  { id: "e1", author: "a" },
  { id: "e2", author: "a" },
];
const options = (controller = new AbortController()) => ({
  controller,
  signal: controller.signal,
  idleMs: 20,
});

const setup = (opts: { session?: boolean; stream?: boolean } = {}) => {
  const calls: string[] = [];
  const listeners: StreamListener[] = [];
  const unsubscribe = mock(() => {});
  const sessionEventStream: SessionEventStream = async (_t, _s, listener) => {
    calls.push("subscribe");
    listeners.push(listener);
    return unsubscribe;
  };
  const get = mock(async (_t: string, _s: string) => {
    calls.push("read");
    return opts.session === false ? undefined : ({ id: "s1", events: stored } as never);
  });
  const service = createSessionsService({
    sessionsStore: { get } as unknown as SessionsStore,
    sessionEventStream: opts.stream === false ? undefined : sessionEventStream,
  });
  return { service, calls, listeners, unsubscribe, get };
};

// Reads a fixed number of entries without closing the sequence.
const take = async (entries: AsyncIterable<FeedEntry>, count: number) => {
  const iterator = entries[Symbol.asyncIterator]();
  const out: FeedEntry[] = [];
  for (let i = 0; i < count; i++) out.push((await iterator.next()).value as FeedEntry);
  return out;
};

describe("sessions service messages", () => {
  test("a missing session is reported and its subscription is dropped again", async () => {
    const { service, unsubscribe } = setup({ session: false });
    expect(await service.messages("t", "s1", options())).toEqual({ status: "session_not_found" });
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  test("subscribes before reading the history, so no event falls in the gap", async () => {
    const { service, calls } = setup();
    await service.messages("t", "s1", options());
    expect(calls).toEqual(["subscribe", "read"]);
  });

  test("replays the stored events first, then live ones, each id once", async () => {
    const { service, listeners } = setup();
    const result = await service.messages("t", "s1", options());
    if (result.status !== "ok") throw new Error("expected a stream");
    // An event that arrives while the history is read is also in the history.
    listeners[0]!("e2", JSON.stringify({ id: "e2", author: "a" }));
    listeners[0]!("e3", JSON.stringify({ id: "e3", author: "b" }));
    const ids = (await take(result.entries, 3)).map((e) => (e as { id: string }).id);
    expect(ids).toEqual(["e1", "e2", "e3"]);
  });

  test("without a live source it still serves the stored events, then reports idle", async () => {
    const { service } = setup({ stream: false });
    const result = await service.messages("t", "s1", options());
    if (result.status !== "ok") throw new Error("expected a stream");
    const entries = await take(result.entries, 3);
    expect(entries.slice(0, 2).map((e) => (e as { id: string }).id)).toEqual(["e1", "e2"]);
    expect(entries[2]).toBe("idle");
  });

  test("aborting the signal ends the sequence and unsubscribes", async () => {
    const { service, unsubscribe } = setup();
    const { controller, signal } = options();
    const result = await service.messages("t", "s1", { signal, idleMs: 60_000 });
    if (result.status !== "ok") throw new Error("expected a stream");
    const done = (async () => {
      const iterator = result.entries[Symbol.asyncIterator]();
      let next = await iterator.next();
      while (!next.done) next = await iterator.next();
      return "ended";
    })();
    await Bun.sleep(5);
    controller.abort();
    expect(await done).toBe("ended");
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  test("a failure while reading is an events_error and drops the subscription", async () => {
    const { service, get, unsubscribe } = setup();
    get.mockRejectedValue(new Error("firestore down"));
    const err = await service.messages("t", "s1", options()).then(
      () => undefined,
      (e) => e,
    );
    expect(err).toBeInstanceOf(DependencyError);
    expect((err as DependencyError).code).toBe("events_error");
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe("sessions service stats", () => {
  test("sums the model usage of the session's events", async () => {
    const service = createSessionsService({
      sessionsStore: {
        get: async () => ({
          events: [{ usageMetadata: { promptTokenCount: 3, totalTokenCount: 5 } }, {}],
        }),
      } as unknown as SessionsStore,
    });
    expect(await service.stats("t", "s1")).toMatchObject({
      events: 2,
      llmCalls: 1,
      tokens: { prompt: 3, total: 5 },
    });
  });

  test("is undefined for a missing session", async () => {
    const service = createSessionsService({
      sessionsStore: { get: async () => undefined } as unknown as SessionsStore,
    });
    expect(await service.stats("t", "nope")).toBeUndefined();
  });
});

describe("sessions service agUi", () => {
  const text = (id: string, body: string) => ({
    id,
    author: "agent",
    content: { role: "model", parts: [{ text: body }] },
  });
  const ended = { status: "succeeded", startedAt: 5 };
  // The mock answers the reads in order: agUi's own first, then messages' history, then each idle re-read.
  const setupAgUi = (...sessions: unknown[]) => {
    const unsubscribe = mock(() => {});
    const listeners: StreamListener[] = [];
    const subscribe = mock(async (_t: string, _s: string, listener: StreamListener) => {
      listeners.push(listener);
      return unsubscribe;
    });
    let read = 0;
    const get = mock(
      async (_t: string, _s: string) => sessions[Math.min(read++, sessions.length - 1)],
    );
    const service = createSessionsService({
      sessionsStore: { get } as unknown as SessionsStore,
      sessionEventStream: subscribe as unknown as SessionEventStream,
    });
    return { service, get, subscribe, unsubscribe, listeners };
  };
  const open = async (
    service: ReturnType<typeof setupAgUi>["service"],
    controller = new AbortController(),
  ) => {
    const result = await service.agUi("t", "s1", { signal: controller.signal, idleMs: 10 });
    if (result.status !== "ok") throw new Error("expected a stream");
    return result.entries;
  };
  const types = (entries: FeedEntry[]) =>
    entries.map((e) => (e === "idle" ? e : (JSON.parse(e.data) as { type: string }).type));

  test("a finished run replays the stored events, then finishes, without subscribing", async () => {
    const { service, subscribe } = setupAgUi({ events: [text("e1", "hi")], run: ended });
    const entries: FeedEntry[] = [];
    for await (const entry of await open(service)) entries.push(entry);
    expect(types(entries)).toEqual([
      "RUN_STARTED",
      "TEXT_MESSAGE_START",
      "TEXT_MESSAGE_CONTENT",
      "TEXT_MESSAGE_END",
      "RUN_FINISHED",
    ]);
    expect(entries.map((e) => (e as { id: string }).id)).toEqual([
      "run-started",
      "e1:0",
      "e1:1",
      "e1:2",
      "run-ended",
    ]);
    expect(JSON.parse((entries[0] as { data: string }).data)).toMatchObject({
      threadId: "s1",
      runId: "s1:5",
    });
    expect(subscribe).not.toHaveBeenCalled();
  });

  test("a failed run ends with its error, or a fixed message", async () => {
    for (const [error, message] of [
      ["boom", "boom"],
      [undefined, "The run failed"],
    ] as const) {
      const { service } = setupAgUi({ events: [], run: { status: "failed", startedAt: 5, error } });
      const entries: FeedEntry[] = [];
      for await (const entry of await open(service)) entries.push(entry);
      expect(JSON.parse((entries.at(-1) as { data: string }).data)).toEqual({
        type: "RUN_ERROR",
        message,
        metadata: { startedAt: 5 },
      });
    }
  });

  test("a missing session is reported", async () => {
    const { service } = setupAgUi(undefined);
    expect(
      await service.agUi("t", "s1", { signal: new AbortController().signal, idleMs: 10 }),
    ).toEqual({
      status: "session_not_found",
    });
  });

  test("a running session streams live events, then finishes on the idle after its run ends", async () => {
    const running = { events: [text("e1", "a")], run: { status: "running", startedAt: 5 } };
    const { service, listeners, unsubscribe } = setupAgUi(running, running, running, {
      events: [text("e1", "a"), text("e2", "b")],
      run: ended,
    });
    const iterator = (await open(service))[Symbol.asyncIterator]();
    const entries: FeedEntry[] = [];
    for (let i = 0; i < 5; i++) entries.push((await iterator.next()).value as FeedEntry);
    expect(types(entries)).toEqual([
      "RUN_STARTED",
      "TEXT_MESSAGE_START",
      "TEXT_MESSAGE_CONTENT",
      "TEXT_MESSAGE_END",
      "idle",
    ]);
    listeners[0]!("e2", JSON.stringify(text("e2", "b")));
    const rest: FeedEntry[] = [];
    for (let next = await iterator.next(); !next.done; next = await iterator.next())
      rest.push(next.value);
    expect(types(rest).filter((t) => t !== "idle")).toEqual([
      "TEXT_MESSAGE_START",
      "TEXT_MESSAGE_CONTENT",
      "TEXT_MESSAGE_END",
      "RUN_FINISHED",
    ]);
    expect(JSON.parse((rest.at(-1) as { data: string }).data)).toMatchObject({ runId: "s1:5" });
    // The end of the stream is the caller's to release, as with messages.
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  test("stored events missing from the live feed are drained before the terminal event", async () => {
    const running = { events: [text("e1", "a")], run: { status: "running", startedAt: 5 } };
    const { service } = setupAgUi(running, running, {
      events: [text("e1", "a"), text("e2", "late")],
      run: ended,
    });
    const entries: FeedEntry[] = [];
    for await (const entry of await open(service)) entries.push(entry);
    const ids = entries.filter((e) => e !== "idle").map((e) => (e as { id: string }).id);
    expect(ids.slice(-4)).toEqual(["e2:0", "e2:1", "e2:2", "run-ended"]);
  });

  test("with no run yet, the run id is fixed at the start and reused when the run ends", async () => {
    const none = { events: [] };
    const { service } = setupAgUi(none, none, {
      events: [],
      run: { status: "succeeded", startedAt: 9 },
    });
    const entries: FeedEntry[] = [];
    for await (const entry of await open(service)) entries.push(entry);
    const data = entries
      .filter((e) => e !== "idle")
      .map((e) => JSON.parse((e as { data: string }).data));
    expect(data[0]).toMatchObject({ type: "RUN_STARTED", runId: "s1" });
    expect(data.at(-1)).toMatchObject({ type: "RUN_FINISHED", runId: "s1" });
  });

  test("with no run that ever appears, the stream stays open until the signal aborts", async () => {
    const none = { events: [] };
    const { service, unsubscribe } = setupAgUi(none);
    const controller = new AbortController();
    const iterator = (await open(service, controller))[Symbol.asyncIterator]();
    const seen: FeedEntry[] = [];
    for (let i = 0; i < 4; i++) seen.push((await iterator.next()).value as FeedEntry);
    expect(types(seen)).toEqual(["RUN_STARTED", "idle", "idle", "idle"]);
    controller.abort();
    expect((await iterator.next()).done).toBe(true);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  test("RUN_STARTED reports the recorded run: pending without one, else its status and start", async () => {
    const started = async (session: unknown) => {
      const { service } = setupAgUi(session);
      const [first] = await take(await open(service), 1);
      return JSON.parse((first as { data: string }).data);
    };
    const none = await started({ events: [] });
    expect(none.metadata).toEqual({ status: "pending" });
    // A first user message is a run about to start; model events with no run are history.
    expect((await started({ events: [{ id: "u", author: "user" }] })).metadata).toEqual({
      status: "pending",
    });
    expect((await started({ events: [text("e1", "hi")] })).metadata).toEqual({ status: "idle" });
    expect(await started({ events: [], run: { status: "running", startedAt: 5 } })).toMatchObject({
      timestamp: 5,
      metadata: { status: "running", startedAt: 5 },
    });
    expect(await started({ events: [], run: ended })).toMatchObject({
      metadata: { status: "succeeded", startedAt: 5 },
    });
  });

  test("the terminal event carries the start of the run found at the end", async () => {
    const none = { events: [] };
    const { service } = setupAgUi(none, none, {
      events: [],
      run: { status: "succeeded", startedAt: 9 },
    });
    const entries: FeedEntry[] = [];
    for await (const entry of await open(service)) entries.push(entry);
    const last = JSON.parse((entries.at(-1) as { data: string }).data);
    expect(last).toMatchObject({ type: "RUN_FINISHED", metadata: { startedAt: 9 } });
    const failed = setupAgUi({ events: [], run: { status: "failed", startedAt: 4 } });
    const out: FeedEntry[] = [];
    for await (const entry of await open(failed.service)) out.push(entry);
    expect(JSON.parse((out.at(-1) as { data: string }).data)).toMatchObject({
      type: "RUN_ERROR",
      metadata: { startedAt: 4 },
    });
  });

  test("an idle tick emits the stored events that appeared since, with no live source", async () => {
    const running = { events: [text("e1", "a")], run: { status: "running", startedAt: 5 } };
    const reads = [
      running,
      running,
      { ...running, events: [text("e1", "a"), text("e2", "b")] },
      { events: [text("e1", "a"), text("e2", "b")], run: ended },
    ];
    let read = 0;
    const service = createSessionsService({
      sessionsStore: {
        get: async () => reads[Math.min(read++, reads.length - 1)],
      } as unknown as SessionsStore,
    });
    const entries: FeedEntry[] = [];
    for await (const entry of await open(service as never)) entries.push(entry);
    const ids = entries.map((e) => (e === "idle" ? e : e.id));
    expect(ids).toEqual([
      "run-started",
      "e1:0",
      "e1:1",
      "e1:2",
      "e2:0",
      "e2:1",
      "e2:2",
      "idle",
      "run-ended",
    ]);
  });

  test("a malformed live entry is skipped and later ones still arrive", async () => {
    const running = { events: [], run: { status: "running", startedAt: 5 } };
    const { service, listeners } = setupAgUi(running, running, running);
    const iterator = (await open(service))[Symbol.asyncIterator]();
    await iterator.next(); // RUN_STARTED
    listeners[0]!("bad", "not json");
    listeners[0]!("e1", JSON.stringify(text("e1", "ok")));
    const types: string[] = [];
    for (let i = 0; i < 4; i++) {
      const entry = (await iterator.next()).value as FeedEntry;
      if (entry !== "idle") types.push((JSON.parse(entry.data) as { type: string }).type);
    }
    expect(types).toEqual(["TEXT_MESSAGE_START", "TEXT_MESSAGE_CONTENT", "TEXT_MESSAGE_END"]);
  });

  test("works when called detached from the service object", async () => {
    const { service } = setupAgUi({ events: [], run: ended });
    const { agUi } = service;
    const result = await agUi("t", "s1", { signal: new AbortController().signal, idleMs: 10 });
    expect(result.status).toBe("ok");
  });
});

describe("sessions service stop", () => {
  test("maps the store's answer to a status", async () => {
    for (const [stopped, status] of [
      [true, "stopped"],
      [false, "run_not_in_progress"],
      [undefined, "session_not_found"],
    ] as const) {
      const service = createSessionsService({
        sessionsStore: { stopRun: async () => stopped } as unknown as SessionsStore,
      });
      expect(await service.stop("t", "s1")).toBe(status);
    }
  });
});
