import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  api,
  shortJobName,
  type AgentInfo,
  type Api,
  type ModelRef,
  type RunMode,
  type SessionSummary,
} from "@/lib/api";
import { readAssistantSettings } from "@/lib/assistant-settings";
import { useJobs } from "@/lib/queries";

import { userTurnText } from "./a2ui-action";
import type { AgUiRun } from "./assistant-ag-ui";
import {
  buildTargetOptions,
  resolveDefaultTarget,
  resolveSavedTarget,
  toChatTitle,
  type AssistantTarget,
  type ChatTurn,
} from "./assistant-model";
import { shouldRetryResume, useAgUiSession } from "./use-ag-ui-session";

export type StartingSession = { taskId: string; sessionId: string };
export type PendingTask = { taskId: string; uploadedNames: Set<string> };

export function pickActiveSessionId(
  sessions: SessionSummary[],
  preferredId?: string | null,
  startingId?: string | null,
): string | null {
  if (startingId && (!sessions.length || sessions.some((s) => s.id === startingId))) {
    return startingId;
  }
  if (preferredId && sessions.some((s) => s.id === preferredId)) {
    return preferredId;
  }
  const latest = sessions.toSorted((a, b) => b.lastUpdateTime - a.lastUpdateTime)[0];
  return latest?.id ?? null;
}

// A message the user has sent that the event stream does not show yet: the job writes it to the
// session only once the run starts. `userTurns` is how many user turns the stream had when it was sent.
export type PendingMessage = { text: string; userTurns: number; chatId?: string };

const countUserTurns = (turns: ChatTurn[]) => turns.filter((turn) => turn.kind === "user").length;

// The pending message after the chat changed to `chatId`: one sent from a new chat (no id yet) stays
// while the page moves to that chat; one sent in another chat is dropped.
export function keepPendingMessage(
  pending: PendingMessage | null,
  chatId: string | undefined,
): PendingMessage | null {
  if (!pending) return null;
  return pending.chatId === chatId || (pending.chatId === undefined && chatId) ? pending : null;
}

// The turns with the sent message added at the end until the stream has a user turn more than it
// had at the send, which is that message.
export function withPendingMessage(turns: ChatTurn[], pending: PendingMessage | null): ChatTurn[] {
  if (!pending || countUserTurns(turns) > pending.userTurns) return turns;
  return [...turns, { id: "pending-message", kind: "user", text: userTurnText(pending.text) }];
}

export function isAwaitingRunStart(
  starting: StartingSession | null,
  chatId: string | undefined,
  activeSessionId: string | null,
  run: AgUiRun | undefined,
): boolean {
  return (
    !!chatId &&
    !!starting &&
    starting.taskId === chatId &&
    activeSessionId === starting.sessionId &&
    (!run || run.status === "pending")
  );
}

// A message resumes a session that already ran, so the stream shows the previous run, finished: the
// stream is then reopened until a run with another start time appears (the job needs a few seconds to
// start it). Gives up after RESUME_WAIT_MS if no run ever starts.
export type ResumedRun = {
  taskId: string;
  sessionId: string;
  previousStartedAt?: number;
  sentAt: number;
};
export const RESUME_WAIT_MS = 120_000;

export function isAwaitingResumedRun(
  resumed: ResumedRun | null,
  chatId: string | undefined,
  activeSessionId: string | null,
  run: AgUiRun | undefined,
  now = Date.now(),
): boolean {
  return (
    !!resumed &&
    resumed.taskId === chatId &&
    resumed.sessionId === activeSessionId &&
    now - resumed.sentAt < RESUME_WAIT_MS &&
    run?.startedAt === resumed.previousStartedAt
  );
}

export function shouldPollSessions(
  sessions: SessionSummary[] | undefined,
  starting: StartingSession | null,
  chatId: string | undefined,
): number | false {
  if (sessions?.some((s) => s.run?.status === "running")) return 5000;
  if (!chatId || starting?.taskId !== chatId) return false;
  const run = sessions?.find((s) => s.id === starting.sessionId)?.run;
  if (run && run.status !== "running") return false;
  return 5000;
}

export async function executeNewChatSend({
  client,
  pending,
  setPending,
  target,
  message,
  files,
  onCreated,
  onUploaded,
  model,
  mode,
}: {
  client: Pick<Api, "create" | "uploadDocument" | "startSession">;
  pending: PendingTask | null;
  setPending: (next: PendingTask | null) => void;
  target: AssistantTarget;
  message: string;
  files: File[];
  onCreated?: (taskId: string) => void;
  onUploaded?: (taskId: string) => void;
  // The model picked for the first message; it also becomes the new task's default.
  model?: ModelRef;
  mode?: RunMode;
}): Promise<{ taskId: string; sessionId?: string }> {
  let state = pending;
  if (!state) {
    const task = await client.create({
      name: toChatTitle(message),
      prompt: message,
      jobName: target.jobName,
      ...(target.agentName && { agentName: target.agentName }),
      ...(model && { defaultModel: model }),
    });
    state = { taskId: task.taskId, uploadedNames: new Set() };
    setPending(state);
    onCreated?.(task.taskId);
  }

  for (const file of files) {
    if (state.uploadedNames.has(file.name)) continue;
    // oxlint-disable-next-line eslint/no-await-in-loop -- documents upload one at a time, in the order the user chose
    await client.uploadDocument(state.taskId, file);
    state.uploadedNames.add(file.name);
    onUploaded?.(state.taskId);
  }

  const started = mode
    ? await client.startSession(state.taskId, message, model, mode)
    : await client.startSession(state.taskId, message, model);
  setPending(null);
  return { taskId: state.taskId, sessionId: started.sessionId };
}

export function useAssistantTargets() {
  const jobsQuery = useJobs();
  const namedJobs = useMemo(
    () => (jobsQuery.data?.jobs ?? []).filter((job) => !!job.name),
    [jobsQuery.data?.jobs],
  );
  const agentQueries = useQueries({
    queries: namedJobs.map((job) => {
      const name = shortJobName(job);
      return {
        queryKey: ["agents", name],
        queryFn: () => api.agents(name),
        enabled: !!job.name,
        retry: false,
      };
    }),
  });

  const agentsByJob = useMemo(() => {
    const map: Record<string, AgentInfo[]> = {};
    namedJobs.forEach((job, i) => {
      const agents = agentQueries[i]?.data?.agents;
      if (agents) map[shortJobName(job)] = agents;
    });
    return map;
  }, [namedJobs, agentQueries]);

  const [saved] = useState(() => readAssistantSettings().defaultTarget);
  const defaultTarget = useMemo(
    () =>
      resolveSavedTarget(saved, namedJobs, agentsByJob) ??
      resolveDefaultTarget(namedJobs, agentsByJob),
    [saved, namedJobs, agentsByJob],
  );
  const options = useMemo(
    () => buildTargetOptions(namedJobs, agentsByJob),
    [namedJobs, agentsByJob],
  );

  return {
    jobsQuery,
    agentsByJob,
    defaultTarget,
    options,
    isPending: jobsQuery.isPending,
  };
}

export function useAssistantChat(
  chatId?: string,
  options?: { onSessionStarted?: (taskId: string, sessionId?: string) => void },
) {
  const queryClient = useQueryClient();
  const targets = useAssistantTargets();
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [startingSession, setStartingSession] = useState<StartingSession | null>(null);
  const [resumedRun, setResumedRun] = useState<ResumedRun | null>(null);
  const [targetOverride, setTargetOverride] = useState<AssistantTarget | undefined>(undefined);
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [pendingMessage, setPendingMessage] = useState<PendingMessage | null>(null);
  const pendingTaskRef = useRef<PendingTask | null>(null);

  const taskQuery = useQuery({
    queryKey: ["task", chatId],
    queryFn: () => api.task(chatId!),
    enabled: !!chatId,
  });

  const sessionsQuery = useQuery({
    queryKey: ["sessions", chatId],
    queryFn: () => api.sessions(chatId!),
    enabled: !!chatId,
    refetchInterval: (query) =>
      shouldPollSessions(query.state.data?.sessions, startingSession, chatId),
  });

  const documentsQuery = useQuery({
    queryKey: ["documents", chatId],
    queryFn: () => api.documents(chatId!),
    enabled: !!chatId,
  });

  const sortedSessions = useMemo(
    () =>
      (sessionsQuery.data?.sessions ?? []).toSorted((a, b) => b.lastUpdateTime - a.lastUpdateTime),
    [sessionsQuery.data?.sessions],
  );

  const activeSessionId = chatId
    ? pickActiveSessionId(
        sortedSessions,
        selectedSessionId,
        startingSession?.taskId === chatId ? startingSession.sessionId : null,
      )
    : null;

  const stream = useAgUiSession(chatId ?? "", chatId ? activeSessionId : null);
  // The send reads the run the stream showed before the message, which the new run must differ from.
  const streamRun = useRef(stream.run);
  useEffect(() => {
    streamRun.current = stream.run;
  });

  const activeTarget: AssistantTarget | undefined = chatId
    ? taskQuery.data?.jobName
      ? { jobName: taskQuery.data.jobName, agentName: taskQuery.data.agentName }
      : undefined
    : (targetOverride ?? targets.defaultTarget);

  const sendMutation = useMutation({
    // The message shows in the thread at once; a failed send takes it back.
    onMutate: ({ text }) =>
      setPendingMessage({
        text: text.trim(),
        userTurns: countUserTurns(stream.turns),
        chatId,
      }),
    onError: () => setPendingMessage(null),
    mutationFn: async ({
      text,
      target,
      files,
      model,
      mode,
    }: {
      text: string;
      target: AssistantTarget;
      files: File[];
      model?: ModelRef;
      mode?: RunMode;
    }) => {
      const trimmed = text.trim();
      if (!chatId) {
        return executeNewChatSend({
          client: api,
          pending: pendingTaskRef.current,
          setPending: (next) => {
            pendingTaskRef.current = next;
          },
          target,
          message: trimmed,
          files,
          model,
          mode,
          onCreated: () => {
            void queryClient.invalidateQueries({ queryKey: ["tasks"] });
          },
          onUploaded: (taskId) => {
            void queryClient.invalidateQueries({ queryKey: ["documents", taskId] });
          },
        });
      }

      if (activeSessionId) {
        // Read before the resume: the streamed run is the one that finished before this message.
        const previousStartedAt = streamRun.current?.startedAt;
        await api.resume(chatId, activeSessionId, trimmed, model, mode);
        return {
          taskId: chatId,
          sessionId: activeSessionId,
          resumed: true as const,
          previousStartedAt,
        };
      }

      const started = await api.startSession(chatId, trimmed, model, mode);
      return { taskId: chatId, sessionId: started.sessionId, resumed: false as const };
    },
    onSuccess: (result) => {
      if (!chatId) {
        setStagedFiles([]);
        if (result.sessionId) {
          setStartingSession({ taskId: result.taskId, sessionId: result.sessionId });
        }
        void queryClient.invalidateQueries({ queryKey: ["tasks"] });
        void queryClient.invalidateQueries({ queryKey: ["sessions", result.taskId] });
        options?.onSessionStarted?.(result.taskId, result.sessionId);
        return;
      }

      if ("resumed" in result && result.resumed && result.sessionId) {
        setResumedRun({
          taskId: chatId,
          sessionId: result.sessionId,
          previousStartedAt: result.previousStartedAt,
          sentAt: Date.now(),
        });
      } else if (result.sessionId) {
        setStartingSession({ taskId: chatId, sessionId: result.sessionId });
      }
      void queryClient.invalidateQueries({ queryKey: ["sessions", chatId] });
    },
  });

  const uploadMutation = useMutation({
    mutationFn: async (files: File[]) => {
      if (!chatId) return;
      for (const file of files) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- documents upload one at a time, in the order the user chose
        await api.uploadDocument(chatId, file);
      }
    },
    onSuccess: () => {
      if (chatId) void queryClient.invalidateQueries({ queryKey: ["documents", chatId] });
    },
  });

  const removeDocumentMutation = useMutation({
    mutationFn: async (documentId: string) => {
      if (!chatId) return;
      await api.deleteDocument(chatId, documentId);
    },
    onSuccess: () => {
      if (chatId) void queryClient.invalidateQueries({ queryKey: ["documents", chatId] });
    },
  });

  const { reset: resetSend } = sendMutation;
  const { reset: resetUpload } = uploadMutation;
  const { reset: resetRemoveDoc } = removeDocumentMutation;

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- a new chat id resets the state and clears a ref, which render-time reset cannot do
    setSelectedSessionId(null);
    setTargetOverride(undefined);
    setStagedFiles([]);
    pendingTaskRef.current = null;
    setStartingSession((prev) => (prev && prev.taskId === chatId ? prev : null));
    setPendingMessage((prev) => keepPendingMessage(prev, chatId));
    resetSend();
    resetUpload();
    resetRemoveDoc();
  }, [chatId, resetSend, resetUpload, resetRemoveDoc]);

  const settledStatus = stream.run?.status;
  useEffect(() => {
    if (
      startingSession &&
      startingSession.taskId === chatId &&
      activeSessionId === startingSession.sessionId &&
      (settledStatus === "succeeded" || settledStatus === "failed")
    ) {
      // oxlint-disable-next-line react/set-state-in-effect -- the chat's pending send is over once its run settles; this clears the marker after the fact
      setStartingSession(null);
    }
  }, [chatId, activeSessionId, startingSession, settledStatus]);

  // The job has not written the run yet (a new chat, or a message that resumed a session): the chat
  // is busy even though the session shows no running run.
  const awaitingResumedRun = isAwaitingResumedRun(resumedRun, chatId, activeSessionId, stream.run);
  const awaitingRun =
    isAwaitingRunStart(startingSession, chatId, activeSessionId, stream.run) || awaitingResumedRun;

  // The stream of a resumed session ends with the previous run: reopen it until the new run shows up.
  const { closed, closes, reconnect } = stream;
  useEffect(() => {
    if (!shouldRetryResume(awaitingResumedRun, closed)) return;
    const timer = setTimeout(reconnect, 2000);
    return () => clearTimeout(timer);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `closes` re-arms the timer after each replayed end
  }, [awaitingResumedRun, closed, closes, reconnect]);

  const resetDraft = () => {
    pendingTaskRef.current = null;
    setPendingMessage(null);
    setStagedFiles([]);
    setTargetOverride(undefined);
    resetSend();
    resetUpload();
    resetRemoveDoc();
  };

  return {
    targets,
    activeTarget,
    setTargetOverride,
    taskQuery,
    sessions: sortedSessions,
    sessionsQuery,
    activeSessionId,
    setSelectedSessionId,
    turns: withPendingMessage(stream.turns, pendingMessage),
    run: stream.run,
    connected: stream.connected,
    error: stream.error,
    awaitingRun,
    documentsQuery,
    stagedFiles,
    addStagedFiles: (files: File[]) => setStagedFiles((prev) => [...prev, ...files]),
    removeStagedFile: (index: number) =>
      setStagedFiles((prev) => prev.filter((_, i) => i !== index)),
    resetDraft,
    sendMutation,
    uploadMutation,
    removeDocumentMutation,
  };
}
