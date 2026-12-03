import { EventType, type AGUIEvent } from "@ag-ui/core";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";

import { streamAgUi } from "@/lib/api";

import { agUiToTurns, initialAgUiState, reduceAgUi, type AgUiState } from "./assistant-ag-ui";

export const scopeKey = (taskId: string, sessionId: string | null): string | null =>
  taskId && sessionId ? `${taskId}/${sessionId}` : null;

// The state of the scope it was built for; any other scope starts empty, so a chat that was just
// opened never shows the turns of the previous one.
export const stateForScope = (
  state: AgUiState,
  scope: string | null,
  key: string | null,
): AgUiState => (key !== null && scope === key ? state : initialAgUiState);

// A closed stream is reopened while a resumed run has not shown up yet.
export const shouldRetryResume = (awaitingResumedRun: boolean, closed: boolean): boolean =>
  awaitingResumedRun && closed;

// A reconnect replays the run that already ended; only an end with a new start time is news.
export const isNewEnd = (previous: number | undefined, next: number | undefined): boolean =>
  next === undefined || next !== previous;

type Stored = {
  scope: string | null;
  state: AgUiState;
  closed: boolean;
  closes: number;
  error: boolean;
};
type Action = { scope: string } & (
  | { type: "events"; events: AGUIEvent[] }
  | { type: "end" | "error" | "reopen" }
);

export const fresh = (scope: string | null): Stored => ({
  scope,
  state: initialAgUiState,
  closed: false,
  closes: 0,
  error: false,
});

export const reduceStored = (stored: Stored, action: Action): Stored => {
  const base = stored.scope === action.scope ? stored : fresh(action.scope);
  switch (action.type) {
    case "events":
      return {
        ...base,
        state: action.events.reduce(reduceAgUi, base.state),
        error: action.events.some((e) => e.type === EventType.RUN_STARTED) ? false : base.error,
      };
    case "end":
      return { ...base, closed: true, closes: base.closes + 1 };
    case "error":
      return { ...base, error: true };
    case "reopen":
      return { ...base, closed: false };
  }
};

// A session as AG-UI events: the turns so far, the run, and how the stream is doing.
export function useAgUiSession(taskId: string, sessionId: string | null) {
  const queryClient = useQueryClient();
  const key = scopeKey(taskId, sessionId);
  const [stored, dispatch] = useReducer(reduceStored, null, () => fresh(null));
  const [attempt, setAttempt] = useState(0);
  const lastEnd = useRef<{ scope: string | null; startedAt?: number }>({ scope: null });

  useEffect(() => {
    if (!key || !sessionId) return;
    let endedStartedAt: number | undefined;
    // A replay delivers thousands of events; fold them once per frame, not one render per event.
    const queue: AGUIEvent[] = [];
    let frame = 0;
    const flush = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (queue.length) dispatch({ scope: key, type: "events", events: queue.splice(0) });
    };
    const stop = streamAgUi(taskId, sessionId, {
      onEvent: (event) => {
        if (event.type === EventType.RUN_FINISHED || event.type === EventType.RUN_ERROR) {
          endedStartedAt = (event.metadata as { startedAt?: number } | undefined)?.startedAt;
        }
        queue.push(event);
        frame ||= requestAnimationFrame(flush);
      },
      onEnd: () => {
        flush();
        dispatch({ scope: key, type: "end" });
        if (lastEnd.current.scope !== key) lastEnd.current = { scope: key };
        if (isNewEnd(lastEnd.current.startedAt, endedStartedAt)) {
          lastEnd.current = { scope: key, startedAt: endedStartedAt };
          void queryClient.invalidateQueries({ queryKey: ["sessions", taskId] });
        }
      },
      onError: () => {
        flush();
        dispatch({ scope: key, type: "error" });
      },
    });
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `attempt` reopens the stream on a reconnect
  }, [queryClient, taskId, sessionId, key, attempt]);

  const reconnect = useCallback(() => {
    if (!key) return;
    dispatch({ scope: key, type: "reopen" });
    setAttempt((n) => n + 1);
  }, [key]);

  const current = stored.scope === key ? stored : fresh(key);
  const state = stateForScope(stored.state, stored.scope, key);
  const turns = useMemo(() => agUiToTurns(state), [state]);
  return {
    turns,
    run: state.run,
    // Once a run start has arrived for this session; a reconnect does not clear it.
    connected: state.run !== undefined,
    closed: current.closed,
    closes: current.closes,
    error: current.error,
    reconnect,
  };
}
