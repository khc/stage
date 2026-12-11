import { expect, mock, test } from "bun:test";

import type { SessionSummary } from "@/lib/api";

import type { ChatTurn } from "./assistant-model";
import {
  executeNewChatSend,
  isAwaitingResumedRun,
  isAwaitingRunStart,
  keepPendingMessage,
  pickActiveSessionId,
  shouldPollSessions,
  withPendingMessage,
  type PendingTask,
} from "./use-assistant-chat";

const summary = (id: string, lastUpdateTime: number): SessionSummary => ({
  id,
  taskId: "t1",
  appName: "app",
  userId: "u1",
  lastUpdateTime,
});

test("pickActiveSessionId prefers starting session across initial transition, then preferred, then latest", () => {
  const list = [summary("old", 10), summary("new", 20)];
  expect(pickActiveSessionId([], null, "starting-1")).toBe("starting-1");
  expect(pickActiveSessionId(list, "old", "starting-missing")).toBe("old");
  expect(pickActiveSessionId(list, null, null)).toBe("new");
  expect(pickActiveSessionId(list, "deleted", null)).toBe("new");
  expect(pickActiveSessionId([], null, null)).toBeNull();
});

test("isAwaitingRunStart stays true across / -> /assistant/$chatId until run settles", () => {
  const starting = { taskId: "t-new", sessionId: "s-new" };
  expect(isAwaitingRunStart(starting, "t-new", "s-new", undefined)).toBe(true);
  expect(isAwaitingRunStart(starting, "t-new", "s-new", { status: "pending" })).toBe(true);
  expect(isAwaitingRunStart(starting, "t-new", "s-new", { status: "running", startedAt: 1 })).toBe(
    false,
  );
  expect(isAwaitingRunStart(starting, "other-task", "s-new", undefined)).toBe(false);
  expect(isAwaitingRunStart(starting, undefined, null, undefined)).toBe(false);
});

test("isAwaitingResumedRun waits until a newer run than the one resumed shows up", () => {
  const resumed = { taskId: "t1", sessionId: "s1", previousStartedAt: 100, sentAt: 1_000 };
  const seen = (startedAt: number, status: "running" | "succeeded" = "succeeded") => ({
    status,
    startedAt,
  });
  // The session still shows the run that finished before the message was sent.
  expect(isAwaitingResumedRun(resumed, "t1", "s1", seen(100), 2_000)).toBe(true);
  // The new run has begun: the running status drives the polling from here.
  expect(isAwaitingResumedRun(resumed, "t1", "s1", seen(900, "running"), 2_000)).toBe(false);
  expect(isAwaitingResumedRun(resumed, "t1", "s1", seen(900), 2_000)).toBe(false);
  // Another chat or session, nothing resumed, or a run that never started within the wait.
  expect(isAwaitingResumedRun(resumed, "t2", "s1", seen(100), 2_000)).toBe(false);
  expect(isAwaitingResumedRun(resumed, "t1", "s2", seen(100), 2_000)).toBe(false);
  expect(isAwaitingResumedRun(null, "t1", "s1", seen(100), 2_000)).toBe(false);
  expect(isAwaitingResumedRun(resumed, "t1", "s1", seen(100), 1_000 + 120_000)).toBe(false);
  // A session that never had a run waits for its first one.
  expect(
    isAwaitingResumedRun(
      { ...resumed, previousStartedAt: undefined },
      "t1",
      "s1",
      undefined,
      2_000,
    ),
  ).toBe(true);
});

test("shouldPollSessions stops polling once a starting session settles", () => {
  const starting = { taskId: "t-new", sessionId: "s-new" };
  expect(shouldPollSessions([], starting, "t-new")).toBe(5000);
  expect(
    shouldPollSessions(
      [{ ...summary("s-new", 20), run: { status: "running", startedAt: 1 } }],
      starting,
      "t-new",
    ),
  ).toBe(5000);
  expect(
    shouldPollSessions(
      [{ ...summary("s-new", 20), run: { status: "failed", startedAt: 1 } }],
      starting,
      "t-new",
    ),
  ).toBe(false);
  expect(
    shouldPollSessions(
      [{ ...summary("s-old", 10), run: { status: "running", startedAt: 1 } }],
      null,
      "t-old",
    ),
  ).toBe(5000);
  expect(shouldPollSessions([summary("s-old", 10)], null, "t-old")).toBe(false);
});

test("executeNewChatSend reuses created task and skips already-uploaded files on retry", async () => {
  let uploadAttempts = 0;
  let pending: PendingTask | null = null;
  const create = mock(async () => ({ taskId: "task-123", name: "Hello", prompt: "Hello" }));
  const uploadDocument = mock(async (_taskId: string, file: File) => {
    uploadAttempts += 1;
    if (file.name === "b.txt" && uploadAttempts === 2) {
      throw new Error("temporary upload error");
    }
    return {
      documentId: `doc-${file.name}`,
      filename: file.name,
      checksum: "c",
      contentType: "text/plain",
    };
  });
  const startSession = mock(async () => ({ operation: "op-1", sessionId: "sess-1" }));

  const fileA = new File(["a"], "a.txt", { type: "text/plain" });
  const fileB = new File(["b"], "b.txt", { type: "text/plain" });

  await expect(
    executeNewChatSend({
      client: { create, uploadDocument, startSession } as never,
      pending,
      setPending: (next) => {
        pending = next;
      },
      target: { jobName: "orchestrator", agentName: "orchestrator" },
      message: "Hello",
      files: [fileA, fileB],
    }),
  ).rejects.toThrow("temporary upload error");

  expect(create).toHaveBeenCalledTimes(1);
  expect(uploadDocument).toHaveBeenCalledTimes(2);
  expect(startSession).toHaveBeenCalledTimes(0);
  expect(pending).not.toBeNull();

  const result = await executeNewChatSend({
    client: { create, uploadDocument, startSession } as never,
    pending,
    setPending: (next) => {
      pending = next;
    },
    target: { jobName: "orchestrator", agentName: "orchestrator" },
    message: "Hello",
    files: [fileA, fileB],
  });

  expect(result).toEqual({ taskId: "task-123", sessionId: "sess-1" });
  expect(create).toHaveBeenCalledTimes(1);
  expect(uploadDocument).toHaveBeenCalledTimes(3);
  expect(startSession).toHaveBeenCalledTimes(1);
  expect(pending).toBeNull();
});

test("executeNewChatSend forwards run mode when specified", async () => {
  const create = mock(async () => ({ taskId: "task-fast" }));
  const startSession = mock(async () => ({ operation: "service", sessionId: "s-fast" }));
  await executeNewChatSend({
    client: { create, uploadDocument: mock(), startSession } as never,
    pending: null,
    setPending: () => {},
    target: { jobName: "orchestrator" },
    message: "Quick ping",
    files: [],
    mode: "quick",
  });
  expect(startSession).toHaveBeenCalledWith("task-fast", "Quick ping", undefined, "quick");
});

test("executeNewChatSend gives the new task its default model and starts the session with it", async () => {
  const create = mock(async (_input: unknown) => ({ taskId: "task-9" }));
  const startSession = mock(async (_t: string, _m: string, _model?: unknown) => ({
    operation: "op",
    sessionId: "s-9",
  }));
  const model = { providerId: "5f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a10", model: "gemini-2.5-flash" };
  await executeNewChatSend({
    client: { create, uploadDocument: mock(), startSession } as never,
    pending: null,
    setPending: () => {},
    target: { jobName: "job" },
    message: "Hi",
    files: [],
    model,
  });
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ defaultModel: model }));
  expect(startSession).toHaveBeenCalledWith("task-9", "Hi", model);

  create.mockClear();
  await executeNewChatSend({
    client: { create, uploadDocument: mock(), startSession } as never,
    pending: null,
    setPending: () => {},
    target: { jobName: "job" },
    message: "Hi",
    files: [],
  });
  expect(Object.keys(create.mock.calls[0]![0] as object)).not.toContain("defaultModel");
});

test("executeNewChatSend carries the reasoning effort of the model to the task and the session", async () => {
  const create = mock(async (_input: unknown) => ({ taskId: "task-9" }));
  const startSession = mock(async (_t: string, _m: string, _model?: unknown) => ({
    operation: "op",
    sessionId: "s-9",
  }));
  const model = {
    providerId: "5f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a10",
    model: "gpt-6-luna",
    reasoningEffort: "none" as const,
  };
  await executeNewChatSend({
    client: { create, uploadDocument: mock(), startSession } as never,
    pending: null,
    setPending: () => {},
    target: { jobName: "job" },
    message: "Hi",
    files: [],
    model,
  });
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ defaultModel: model }));
  expect(startSession).toHaveBeenCalledWith("task-9", "Hi", model);
});

const userTurn = (id: string, text: string): ChatTurn => ({ id, kind: "user", text });
const reply: ChatTurn = {
  id: "a1",
  kind: "assistant",
  textSegments: ["hi"],
  tools: [],
  thoughts: [],
  a2ui: [],
};

test("a sent message shows at once, after the turns already there, until the stream has it", () => {
  const before = [userTurn("u1", "first"), reply];
  const pending = { text: "second", userTurns: 1 };
  expect(withPendingMessage(before, pending)).toEqual([
    ...before,
    expect.objectContaining({ kind: "user", text: "second" }),
  ]);
  // The stream now has a second user turn: the real one replaces the local copy.
  const streamed = [...before, userTurn("u2", "second")];
  expect(withPendingMessage(streamed, pending)).toBe(streamed);
  expect(withPendingMessage(before, null)).toBe(before);
});

test("a pending message is shown as the user's turn text, so an agent surface click reads as its action", () => {
  const [turn] = withPendingMessage([], { text: "hello", userTurns: 0 });
  expect(turn).toMatchObject({ kind: "user", text: "hello" });
});

test("a message sent from a new chat survives the page moving to that chat; one from another chat does not", () => {
  const fromNew = { text: "hi", userTurns: 0 };
  const inChat = { text: "hi", userTurns: 2, chatId: "chat-1" };
  expect(keepPendingMessage(fromNew, undefined)).toBe(fromNew);
  expect(keepPendingMessage(fromNew, "chat-1")).toBe(fromNew);
  expect(keepPendingMessage(inChat, "chat-1")).toBe(inChat);
  expect(keepPendingMessage(inChat, "chat-2")).toBeNull();
  expect(keepPendingMessage(inChat, undefined)).toBeNull();
  expect(keepPendingMessage(null, "chat-1")).toBeNull();
});
