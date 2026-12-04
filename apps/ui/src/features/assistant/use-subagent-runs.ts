import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";

import { api, type SessionSummary, type Task } from "@/lib/api";
import { useTasks } from "@/lib/queries";

import type { SubagentRun } from "./assistant-model";

type ChildTask = Pick<
  Task,
  "taskId" | "prompt" | "jobName" | "agentName" | "parentTaskId" | "parentSessionId"
>;

// The tasks an agent delegated from this task's session, each with its newest session. A task whose
// session has not arrived, or has no run recorded yet, is left out until it has.
export const toSubagentRuns = (
  tasks: ChildTask[],
  parentTaskId: string,
  parentSessionId: string,
  sessionsByTask: Record<string, SessionSummary[] | undefined>,
): SubagentRun[] =>
  tasks.flatMap(({ taskId, prompt, jobName, agentName, ...parent }) => {
    if (
      parent.parentTaskId !== parentTaskId ||
      parent.parentSessionId !== parentSessionId ||
      !jobName ||
      !agentName
    )
      return [];
    const newest = (sessionsByTask[taskId] ?? [])
      .flatMap((session) => (session.run ? [{ session, run: session.run }] : []))
      .toSorted((a, b) => b.run.startedAt - a.run.startedAt)[0];
    return newest
      ? [
          {
            taskId,
            sessionId: newest.session.id,
            jobName,
            agentName,
            prompt,
            startedAt: newest.run.startedAt,
            running: newest.run.status === "running",
          },
        ]
      : [];
  });

// A platform event never reports the end of a run, so a run that is not streamed is polled until it ends.
export const pollWhileRunning = (data: { sessions: SessionSummary[] } | undefined) =>
  data?.sessions.some((session) => session.run?.status === "running") ? 5000 : false;

// The runs of the tasks the chat's session delegated to.
export function useSubagentRuns(taskId: string, sessionId: string | null): SubagentRun[] {
  const tasks = useTasks().data?.tasks;
  const children = useMemo(
    () =>
      sessionId
        ? (tasks ?? []).filter(
            (task) => task.parentTaskId === taskId && task.parentSessionId === sessionId,
          )
        : [],
    [tasks, taskId, sessionId],
  );
  const sessionsByTask = useQueries({
    queries: children.map((child) => ({
      queryKey: ["sessions", child.taskId],
      queryFn: () => api.sessions(child.taskId),
      refetchInterval: (query: { state: { data?: { sessions: SessionSummary[] } } }) =>
        pollWhileRunning(query.state.data),
    })),
    combine: (results) =>
      Object.fromEntries(
        results.map((result, i) => [children[i]!.taskId, result.data?.sessions]),
      ) as Record<string, SessionSummary[] | undefined>,
  });
  return useMemo(
    () => (sessionId ? toSubagentRuns(children, taskId, sessionId, sessionsByTask) : []),
    [children, taskId, sessionId, sessionsByTask],
  );
}
