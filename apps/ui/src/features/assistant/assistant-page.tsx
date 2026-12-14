import type { ActionPayload } from "@a2ui/web_core/v1_0";
import { ErrorBox } from "@stage/ui/blocks/states";
import { useEffect, useMemo, useState } from "react";

import { type ModelRef, type RunMode } from "@/lib/api";
import { readAssistantSettings } from "@/lib/assistant-settings";
import {
  modelOptions,
  pickedEffort,
  pickedModel,
  withEffort,
  type EffortPick,
  type ModelPick,
} from "@/lib/models";
import { NEW_CHAT_EVENT, useNav } from "@/lib/nav";
import { useProviders, useTasks } from "@/lib/queries";
import type { Effort } from "@/lib/reasoning-effort";

import { a2uiActionText } from "./a2ui-action";
import { AssistantComposer } from "./assistant-composer";
import {
  childTaskCountMap,
  isQuickServiceAvailable,
  resolveEffectiveRunMode,
} from "./assistant-model";
import { AssistantThread } from "./assistant-thread";
import { useAssistantChat } from "./use-assistant-chat";
import { useSubagentRuns } from "./use-subagent-runs";

// The browser reports no status for a stream it gave up on, so the cause is not known.
const STREAM_ERROR = new Error("The session stream could not be opened.");

export function AssistantPage({ chatId }: { chatId?: string }) {
  const { openAssistant } = useNav();
  const tasksQuery = useTasks();
  const [draft, setDraft] = useState("");
  // The model picked in the message box. An open chat starts on its task's default; a new chat on
  // the last pick, or the default model of the settings; the pick is not written back to the task.
  const [modelPick, setModelPick] = useState<ModelPick | null>(null);
  const [lastModel, setLastModel] = useState<ModelRef | undefined>(
    () => readAssistantSettings().defaultModel,
  );
  // The reasoning effort picked for the message, kept like the model: per chat, the last pick for a new one.
  const [effortPick, setEffortPick] = useState<EffortPick | null>(null);
  const [lastEffort, setLastEffort] = useState<Effort | undefined>();
  const [runMode, setRunMode] = useState<RunMode>(() => readAssistantSettings().runMode);
  const models = modelOptions(useProviders().data?.providers ?? []);

  // A different chat starts with an empty draft: reset while rendering, not in an effect.
  const [draftChatId, setDraftChatId] = useState(chatId);
  if (draftChatId !== chatId) {
    setDraftChatId(chatId);
    setDraft("");
  }

  const chat = useAssistantChat(chatId, {
    onSessionStarted: (newTaskId) => {
      void openAssistant(newTaskId);
    },
  });

  const pickKey = chatId ?? "new";
  const model = pickedModel(
    modelPick,
    pickKey,
    models,
    chatId ? chat.taskQuery.data?.defaultModel : lastModel,
  );
  const effort = pickedEffort(
    effortPick,
    pickKey,
    models,
    model,
    chatId ? chat.taskQuery.data?.defaultModel?.reasoningEffort : lastEffort,
  );
  const allTasks = tasksQuery.data?.tasks;
  const childCounts = useMemo(() => childTaskCountMap(allTasks ?? []), [allTasks]);
  const agents = chat.activeTarget
    ? chat.targets.agentsByJob[chat.activeTarget.jobName]
    : undefined;

  const { turns } = chat;
  const subagents = useSubagentRuns(chatId ?? "", chat.activeSessionId);

  const activeSessionSummary = chat.sessions.find((s) => s.id === chat.activeSessionId);
  // The streamed run once it has arrived; until then the session list's, which also has the mode.
  const run: { status: string; error?: string } | undefined = chat.connected
    ? chat.run
    : activeSessionSummary?.run;
  const runStatus = run?.status;
  const runFailure = run?.status === "failed" ? (run.error ?? "The run failed.") : undefined;
  const isRunning = runStatus === "running" || chat.sendMutation.isPending || chat.awaitingRun;
  // An open chat is loading until its session list is in, then until its stream has connected or
  // failed: the empty state is for a chat with no session, not for one whose session has not arrived yet.
  const isLoadingSession =
    !!chatId &&
    (chat.sessionsQuery.isPending || (!!chat.activeSessionId && !chat.connected && !chat.error));

  const serviceAvailable = isQuickServiceAvailable(
    chat.targets.jobsQuery.data?.jobs ?? [],
    chat.activeTarget?.jobName,
  );
  const effectiveRunMode = resolveEffectiveRunMode(runMode, serviceAvailable);

  const disabledReason = !chat.activeTarget
    ? chat.targets.isPending
      ? "Loading workspace agents…"
      : "No Cloud Run jobs are configured yet."
    : isRunning
      ? "The assistant is still responding…"
      : undefined;

  const handleSubmit = () => {
    if (!chat.activeTarget || !draft.trim()) return;
    const text = draft;
    // The composer empties at once and gets the text back if the send fails.
    setDraft("");
    chat.sendMutation.mutate(
      {
        text,
        target: chat.activeTarget,
        files: chat.stagedFiles,
        model: withEffort(model, effort),
        mode: effectiveRunMode,
      },
      {
        onError: () => setDraft((current) => current || text),
      },
    );
  };

  // A click on an agent's surface goes to the agent as the next message, unless a run is going.
  const handleA2uiAction = (action: ActionPayload) => {
    const text = a2uiActionText(action, { running: isRunning });
    if (!text || !chat.activeTarget) return;
    chat.sendMutation.mutate({
      text,
      target: chat.activeTarget,
      files: [],
      model: withEffort(model, effort),
      mode: effectiveRunMode,
    });
  };

  // The "New chat" button in the top bar asks for a clean draft; it navigates to / itself.
  useEffect(() => {
    const onNewChat = () => {
      setDraft("");
      chat.resetDraft();
    };
    window.addEventListener(NEW_CHAT_EVENT, onNewChat);
    return () => window.removeEventListener(NEW_CHAT_EVENT, onNewChat);
  });

  const pageError =
    chat.sendMutation.error ??
    chat.uploadMutation.error ??
    chat.removeDocumentMutation.error ??
    (chatId ? (chat.taskQuery.error ?? (chat.error ? STREAM_ERROR : null)) : null);

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {pageError && (
          <div className="mx-auto w-full max-w-3xl px-4 pt-3 md:px-6">
            <ErrorBox
              error={pageError}
              retry={
                chatId && chat.taskQuery.isError ? () => void chat.taskQuery.refetch() : undefined
              }
            />
          </div>
        )}
        <AssistantThread
          turns={turns}
          agents={agents}
          target={chat.activeTarget}
          isRunning={isRunning}
          isLoadingSession={isLoadingSession}
          runError={runFailure}
          childCount={chatId ? (childCounts.get(chatId) ?? 0) : 0}
          taskId={chatId}
          subagents={subagents}
          onStarterSelect={(prompt) => setDraft(prompt)}
          onA2uiAction={handleA2uiAction}
        />
        <AssistantComposer
          value={draft}
          onChange={setDraft}
          onSubmit={handleSubmit}
          target={chat.activeTarget}
          targetOptions={chat.targets.options}
          targetLocked={!!chatId}
          onTargetChange={chat.setTargetOverride}
          modelOptions={models}
          model={model}
          onModelChange={(next) => {
            setModelPick({ key: pickKey, model: next });
            setLastModel(next);
          }}
          effort={effort}
          onEffortChange={(next) => {
            setEffortPick({ key: pickKey, effort: next });
            setLastEffort(next);
          }}
          hasHistory={turns.length > 0}
          runMode={effectiveRunMode}
          onRunModeChange={setRunMode}
          serviceAvailable={serviceAvailable}
          stagedFiles={chat.stagedFiles}
          documents={chat.documentsQuery.data?.documents ?? []}
          onAttachFiles={(files) => {
            if (chatId) chat.uploadMutation.mutate(files);
            else chat.addStagedFiles(files);
          }}
          onRemoveStagedFile={chat.removeStagedFile}
          onDeleteDocument={
            chatId ? (documentId) => chat.removeDocumentMutation.mutate(documentId) : undefined
          }
          disabled={!chat.activeTarget || runStatus === "running" || chat.awaitingRun}
          disabledReason={disabledReason}
          isSending={chat.sendMutation.isPending}
          isUploading={chat.uploadMutation.isPending}
        />
      </div>
    </div>
  );
}
