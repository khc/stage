import type { ActionPayload } from "@a2ui/web_core/v1_0";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExternalLink, MessageSquare, PanelLeft, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { ConfirmDelete } from "@/components/confirm-delete";
import { ErrorBox, IdBadge } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api, taskTitle, type ModelRef, type RunMode, type Task } from "@/lib/api";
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
import { cn } from "@/lib/utils";

import { a2uiActionText } from "./a2ui-action";
import { AssistantComposer } from "./assistant-composer";
import {
  childTaskCountMap,
  isQuickServiceAvailable,
  resolveEffectiveRunMode,
  rootChatTasks,
  textChatTasks,
  targetKey,
  targetLabel,
} from "./assistant-model";
import { AssistantThread } from "./assistant-thread";
import { useAssistantChat } from "./use-assistant-chat";
import { useSubagentRuns } from "./use-subagent-runs";

// The browser reports no status for a stream it gave up on, so the cause is not known.
const STREAM_ERROR = new Error("The session stream could not be opened.");

function ThreadList({
  tasks,
  childCounts,
  activeChatId,
  search,
  onSearchChange,
  onSelectChat,
  onDeletedChat,
}: {
  tasks: Task[];
  childCounts: Map<string, number>;
  activeChatId?: string;
  search: string;
  onSearchChange: (next: string) => void;
  onSelectChat: (taskId: string) => void;
  onDeletedChat: (taskId: string) => void;
}) {
  const query = search.trim().toLowerCase();
  const filtered = query
    ? tasks.filter((task) =>
        `${taskTitle(task)} ${task.jobName ?? ""} ${task.agentName ?? ""}`
          .toLowerCase()
          .includes(query),
      )
    : tasks;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-2.5">
      {tasks.length > 5 && (
        <div className="relative">
          <Search className="absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
          <Input
            aria-label="Search conversations"
            placeholder="Search chats…"
            className="h-8 rounded-lg pl-8 text-xs"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pr-0.5">
        {!filtered.length ? (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            {tasks.length ? "No matching conversations." : "Your conversations appear here."}
          </p>
        ) : (
          filtered.map((task) => {
            const active = task.taskId === activeChatId;
            const subtasks = childCounts.get(task.taskId) ?? 0;
            return (
              <div
                key={task.taskId}
                className={cn(
                  "group flex items-center gap-1 rounded-lg px-2 py-0.5 transition-colors",
                  active ? "bg-accent text-accent-foreground" : "hover:bg-muted/60",
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelectChat(task.taskId)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm leading-5"
                >
                  <MessageSquare
                    className={cn(
                      "size-3.5 shrink-0",
                      active ? "text-primary" : "text-muted-foreground",
                    )}
                  />
                  <span className="min-w-0 flex-1 truncate">{taskTitle(task)}</span>
                  {subtasks > 0 && (
                    <Badge variant="secondary" className="h-5 px-1.5 text-xs">
                      {subtasks}
                    </Badge>
                  )}
                </button>
                <div className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  <ConfirmDelete
                    size="icon-xs"
                    label="Delete conversation"
                    question={`Delete "${taskTitle(task)}"${subtasks ? ` and its ${subtasks} subtask${subtasks === 1 ? "" : "s"}` : ""}?`}
                    remove={() => api.deleteTask(task.taskId)}
                    onDeleted={() => onDeletedChat(task.taskId)}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function AssistantPage({ chatId }: { chatId?: string }) {
  const queryClient = useQueryClient();
  const { openAssistant } = useNav();
  const tasksQuery = useTasks();
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [railOpen, setRailOpen] = useState(false);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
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
  const agentsByJob = chat.targets.agentsByJob;
  const rootTasks = useMemo(
    () => textChatTasks(rootChatTasks(allTasks ?? []), agentsByJob),
    [allTasks, agentsByJob],
  );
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

  const activeLabel = chat.activeTarget ? targetLabel(chat.activeTarget) : undefined;
  const activeOption = chat.activeTarget
    ? chat.targets.options.find((option) => option.id === targetKey(chat.activeTarget!))
    : undefined;
  const activeDisplayLabel = activeOption
    ? activeOption.agentName
      ? activeOption.label
      : activeOption.jobLabel
    : activeLabel;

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
      setMobileRailOpen(false);
    };
    window.addEventListener(NEW_CHAT_EVENT, onNewChat);
    return () => window.removeEventListener(NEW_CHAT_EVENT, onNewChat);
  });

  const handleDeletedChat = (deletedId: string) => {
    queryClient.removeQueries({ queryKey: ["task", deletedId] });
    queryClient.removeQueries({ queryKey: ["sessions", deletedId] });
    queryClient.removeQueries({ queryKey: ["documents", deletedId] });
    void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    if (chatId === deletedId) void openAssistant();
  };

  const pageError =
    chat.sendMutation.error ??
    chat.uploadMutation.error ??
    chat.removeDocumentMutation.error ??
    (chatId ? (chat.taskQuery.error ?? (chat.error ? STREAM_ERROR : null)) : null);

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {railOpen && (
        <aside
          aria-label="Conversations"
          className="hidden w-68 shrink-0 flex-col border-r bg-muted/20 md:flex"
        >
          <ThreadList
            tasks={rootTasks}
            childCounts={childCounts}
            activeChatId={chatId}
            search={search}
            onSearchChange={setSearch}
            onSelectChat={(id) => void openAssistant(id)}
            onDeletedChat={handleDeletedChat}
          />
        </aside>
      )}
      <Sheet open={mobileRailOpen} onOpenChange={setMobileRailOpen}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetHeader className="border-b px-4 py-3">
            <SheetTitle className="flex items-center gap-2 text-sm font-medium">
              <img src="/stage.svg" alt="" aria-hidden className="size-4" />
              Conversations
            </SheetTitle>
          </SheetHeader>
          <ThreadList
            tasks={rootTasks}
            childCounts={childCounts}
            activeChatId={chatId}
            search={search}
            onSearchChange={setSearch}
            onSelectChat={(id) => {
              setMobileRailOpen(false);
              void openAssistant(id);
            }}
            onDeletedChat={handleDeletedChat}
          />
        </SheetContent>
      </Sheet>
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
          <Button
            variant="ghost"
            size="icon-sm"
            className="md:hidden"
            aria-label="Open conversations"
            onClick={() => setMobileRailOpen(true)}
          >
            <PanelLeft />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="hidden md:inline-flex"
            aria-label={railOpen ? "Hide conversations" : "Show conversations"}
            onClick={() => setRailOpen((open) => !open)}
          >
            <PanelLeft />
          </Button>
          <h1 className="min-w-0 flex-1 truncate text-sm font-medium">
            {chatId && chat.taskQuery.data ? taskTitle(chat.taskQuery.data) : "New conversation"}
          </h1>
          {activeDisplayLabel && (
            <IdBadge
              variant="secondary"
              className="hidden text-xs sm:inline-flex"
              icon={<img src="/stage.svg" alt="" aria-hidden className="size-3.5" />}
              label={activeDisplayLabel}
              systemId={activeLabel}
              title={activeOption?.description}
            />
          )}
          {chatId && (
            <Link
              to="/tasks/$taskId"
              params={{ taskId: chatId }}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              Open task
              <ExternalLink className="size-3" />
            </Link>
          )}
        </div>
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
