import { expect, test } from "bun:test";

import type { SessionSummary } from "@/lib/api";

import { pollWhileRunning, toSubagentRuns } from "./use-subagent-runs";

const child = (taskId: string, extra: Record<string, unknown> = {}) => ({
  taskId,
  prompt: "find Alien",
  jobName: "knowledge",
  agentName: "imdb",
  parentTaskId: "chat",
  parentSessionId: "s1",
  ...extra,
});
const session = (
  id: string,
  status: "running" | "succeeded" | "failed",
  startedAt = 0,
): SessionSummary => ({
  id,
  taskId: "x",
  appName: "a",
  userId: "u",
  lastUpdateTime: 5,
  run: { status, startedAt },
});

test("toSubagentRuns keeps the tasks delegated from this task and session, with their newest session", () => {
  const runs = toSubagentRuns(
    [
      child("a"),
      child("other-task", { parentTaskId: "elsewhere" }),
      child("other-session", { parentSessionId: "s2" }),
      child("no-agent", { agentName: undefined }),
    ],
    "chat",
    "s1",
    {
      a: [session("old", "succeeded", 1), session("new", "running", 9)],
      "other-task": [session("x", "running", 1)],
      "other-session": [session("y", "running", 1)],
      "no-agent": [session("z", "running", 1)],
    },
  );
  expect(runs).toEqual([
    {
      taskId: "a",
      sessionId: "new",
      jobName: "knowledge",
      agentName: "imdb",
      prompt: "find Alien",
      startedAt: 9,
      running: true,
    },
  ]);
});

test("toSubagentRuns leaves out a task whose session has not arrived or has no run yet", () => {
  const tasks = [child("a"), child("b")];
  const runs = toSubagentRuns(tasks, "chat", "s1", {
    a: undefined,
    b: [{ ...session("s", "running"), run: undefined }],
  });
  expect(runs).toEqual([]);
});

test("toSubagentRuns maps a finished run to not running", () => {
  const [run] = toSubagentRuns([child("a")], "chat", "s1", { a: [session("s", "failed", 3)] });
  expect(run?.running).toBe(false);
});

test("pollWhileRunning polls while a session runs and stops once none does", () => {
  expect(pollWhileRunning({ sessions: [session("a", "running", 1)] })).toBe(5000);
  expect(pollWhileRunning({ sessions: [session("a", "succeeded", 1)] })).toBe(false);
  expect(pollWhileRunning(undefined)).toBe(false);
});
