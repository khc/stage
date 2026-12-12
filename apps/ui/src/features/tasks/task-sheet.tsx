import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box,
  ChevronRight,
  CircleArrowLeft,
  Clock3,
  CornerDownRight,
  Database,
  FileText,
  MoreHorizontal,
  Play,
  RefreshCw,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  Workflow,
} from "lucide-react";
import { useState } from "react";

import { JsonView } from "@/components/json-view";
import { PaneHeader, PaneTab, PaneTabsList, TabCount, paneBody } from "@/components/pane";
import { ResizableSheetContent } from "@/components/resizable-sheet";
import { CopyButton, Empty, ErrorBox, IdLine, Loading, Overline } from "@/components/states";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { Sheet } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { api, formatTime, taskTitle, timeAgo } from "@/lib/api";
import { useNav } from "@/lib/nav";
import { useTasks } from "@/lib/queries";

import {
  DeleteSession,
  EventCard,
  LastOutput,
  PromptPreview,
  RunBadge,
  RunHostBadge,
  SessionComposer,
  SessionStatsBar,
  StructuredInputNotice,
  TaskDocuments,
  freeTextInputHint,
  pairSessionEvents,
  sessionHeading,
  sessionRefetchInterval,
  useJobAgents,
  useSessionStream,
} from "./session-parts";
import { countDescendants } from "./task-tree";
import { useRunTask } from "./use-run-task";

// The open session fills the pane: the thread scrolls and the composer stays below it.
const sessionBody = "flex min-h-0 flex-col overflow-hidden px-6 pt-2";

export function TaskSheet({ taskId, sessionId }: { taskId?: string; sessionId?: string }) {
  const { closeTask } = useNav();
  return (
    <Sheet open={!!taskId} onOpenChange={(open) => !open && void closeTask()}>
      <ResizableSheetContent label="task details" className="gap-0">
        {taskId && <TaskDetails key={taskId} taskId={taskId} sessionId={sessionId ?? null} />}
      </ResizableSheetContent>
    </Sheet>
  );
}

// Separates destructive task deletion from the primary Run task CTA and from Delete session.
function TaskActionsMenu({
  disabled,
  question,
  remove,
  onDeleted,
}: {
  disabled: boolean;
  question: string;
  remove: () => Promise<unknown>;
  onDeleted: () => void;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const mutation = useMutation({
    mutationFn: remove,
    onSuccess: () => {
      setConfirmOpen(false);
      onDeleted();
    },
  });
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="outline" size="icon" aria-label="Task actions" title="Task actions" />
          }
        >
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            variant="destructive"
            disabled={disabled}
            title={disabled ? "Loading task details…" : undefined}
            onClick={() => setConfirmOpen(true)}
          >
            <Trash2 />
            Delete task
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog
        open={confirmOpen}
        onOpenChange={(next) => {
          setConfirmOpen(next);
          if (!next) mutation.reset();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete task</AlertDialogTitle>
            <AlertDialogDescription role={mutation.isError ? "alert" : undefined}>
              {mutation.isError ? mutation.error.message : question}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={mutation.isPending}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending ? <Spinner /> : <Trash2 />}
              Delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function TaskDetails({ taskId, sessionId }: { taskId: string; sessionId: string | null }) {
  const client = useQueryClient();
  const { closeTask, openTask, openSession, closeSession: closeSessionNav } = useNav();
  const runTask = useRunTask();
  const [tab, setTab] = useState("sessions");
  const [startingId, setStartingId] = useState<string | null>(null);
  const selectSession = (id: string) => {
    void openSession(id);
  };
  const closeSession = () => {
    setStartingId(null);
    void closeSessionNav();
  };
  const task = useQuery({ queryKey: ["task", taskId], queryFn: () => api.task(taskId) });
  const sessions = useQuery({
    queryKey: ["sessions", taskId],
    queryFn: () => api.sessions(taskId),
    enabled: !!task.data,
    refetchInterval: (query) =>
      tab === "output" || query.state.data?.sessions.some((s) => s.run?.status === "running")
        ? 5000
        : false,
  });
  const documents = useQuery({
    queryKey: ["documents", taskId],
    queryFn: () => api.documents(taskId),
    enabled: !!task.data,
  });
  const detail = useQuery({
    queryKey: ["session", taskId, sessionId],
    queryFn: () => api.session(taskId, sessionId!),
    enabled: !!sessionId,
    refetchInterval: (query) =>
      sessionRefetchInterval(query.state.data, !!sessionId && sessionId === startingId),
  });
  const agents = useJobAgents(task.data?.jobName);
  // The delete question names the sub-tasks, so it waits for the task list.
  const tasksQuery = useTasks();
  const allTasks = tasksQuery.data?.tasks ?? [];
  useSessionStream(taskId, tab === "sessions" ? sessionId : null);
  const list = (sessions.data?.sessions ?? []).toSorted(
    (a, b) => b.lastUpdateTime - a.lastUpdateTime,
  );

  if (task.isPending) return <Loading label="Loading task…" />;
  if (task.isError) return <ErrorBox error={task.error} retry={() => void task.refetch()} />;
  const data = task.data;
  const latest = list[0];
  const parent = allTasks.find((candidate) => candidate.taskId === data.parentTaskId);
  const subTasks = countDescendants(allTasks, taskId);
  const registeredAgents = agents.data?.agents ?? [];
  const checkingInputSchema = !!data.jobName && agents.isPending && !agents.data;
  const startInputHint = !data.jobName
    ? "Assign a job before messaging the agent."
    : data.agentName
      ? freeTextInputHint(registeredAgents.find((a) => a.name === data.agentName)?.inputSchema)
      : registeredAgents.length && registeredAgents.every((a) => freeTextInputHint(a.inputSchema))
        ? freeTextInputHint(registeredAgents[0]?.inputSchema)
        : undefined;
  const stateKeys = detail.data ? Object.keys(detail.data.state).length : 0;
  const pairedEvents = detail.data ? pairSessionEvents(detail.data.events) : [];
  const isLiveSession = detail.data?.run?.status === "running" || sessionId === startingId;
  return (
    <>
      <PaneHeader eyebrow="TASK DETAILS" icon={<FileText />} title={taskTitle(data)} id={taskId}>
        <Badge variant="outline" className="max-w-full truncate font-mono">
          <Box />
          {data.jobName ?? "Unassigned job"}
        </Badge>
        <Badge
          variant={data.agentName ? "secondary" : "outline"}
          className="max-w-full truncate"
          title="Agent that runs this task"
        >
          <Workflow />
          {data.agentName ?? "Default agent"}
        </Badge>
        {latest?.run && (
          <span
            className="inline-flex items-center gap-1.5"
            title={`Latest run ${formatTime(latest.lastUpdateTime)}`}
          >
            <RunBadge run={latest.run} />
            <span className="text-xs text-muted-foreground">{timeAgo(latest.lastUpdateTime)}</span>
          </span>
        )}
        {data.parentTaskId && (
          <Button
            variant="outline"
            size="sm"
            title="The task that delegated this one"
            onClick={() => void openTask(data.parentTaskId!)}
          >
            <CornerDownRight />
            Sub-task of {parent ? taskTitle(parent) : data.parentTaskId.slice(0, 8)}
          </Button>
        )}
        {subTasks > 0 && (
          <Badge variant="secondary" title="Tasks that this one delegated, and theirs">
            {subTasks} sub-task{subTasks === 1 ? "" : "s"}
          </Badge>
        )}
        <span className="ml-auto flex items-center gap-2">
          <Button
            onClick={() => runTask.mutate(taskId)}
            disabled={!data.jobName || runTask.isPending}
          >
            {runTask.isPending ? <Spinner /> : <Play />}
            Run task
          </Button>
          <TaskActionsMenu
            disabled={!tasksQuery.isSuccess}
            question={`Delete this task${list.length ? ` and its ${list.length} session${list.length === 1 ? "" : "s"}` : ""}${subTasks ? `${list.length ? "," : ""} and its ${subTasks} sub-task${subTasks === 1 ? "" : "s"} with their sessions` : ""}?`}
            remove={() => api.deleteTask(taskId)}
            onDeleted={() => {
              client.removeQueries({ queryKey: ["task", taskId] });
              client.removeQueries({ queryKey: ["sessions", taskId] });
              void client.invalidateQueries({ queryKey: ["tasks"] });
              void closeTask();
            }}
          />
        </span>
      </PaneHeader>
      <Tabs value={tab} onValueChange={setTab} className="min-h-0 flex-1 gap-0">
        <PaneTabsList className="[scrollbar-width:none] overflow-x-auto [&::-webkit-scrollbar]:hidden">
          <PaneTab value="sessions">
            <Terminal />
            Sessions <TabCount>{list.length}</TabCount>
          </PaneTab>
          <PaneTab value="output">
            <Sparkles />
            Output
          </PaneTab>
          <PaneTab value="prompt">
            <FileText />
            Prompt
          </PaneTab>
          <PaneTab value="documents">
            <Upload />
            Documents <TabCount>{documents.data?.documents.length ?? 0}</TabCount>
          </PaneTab>
        </PaneTabsList>
        <TabsContent value="sessions" className={sessionBody}>
          {sessionId ? (
            <>
              <div className="-mx-6 flex items-center gap-2 border-b px-6 pb-2">
                <Button
                  variant="ghost"
                  size="icon"
                  className="-ml-1.5 shrink-0 text-primary"
                  aria-label="All sessions"
                  title="All sessions"
                  onClick={closeSession}
                >
                  <CircleArrowLeft className="size-5" />
                </Button>
                {detail.data && (
                  <>
                    <h3
                      className="min-w-0 flex-1 truncate text-base font-medium"
                      title={detail.data.name ?? undefined}
                    >
                      {sessionHeading(detail.data.name) ?? "Session activity"}
                    </h3>
                    <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground">
                      {detail.data.events.length}{" "}
                      {detail.data.events.length === 1 ? "event" : "events"}
                    </span>
                    <RunBadge run={detail.data.run} />
                    {detail.data.run?.mode === "quick" && (
                      <RunHostBadge run={detail.data.run} jobName={data.jobName} />
                    )}
                    <DeleteSession
                      taskId={taskId}
                      sessionId={detail.data.id}
                      onDeleted={closeSession}
                    />
                  </>
                )}
              </div>
              {detail.isPending ? (
                <div className="pt-4">
                  <Loading label="Loading session…" />
                </div>
              ) : detail.isError ? (
                <div className="pt-4">
                  <ErrorBox error={detail.error} retry={() => void detail.refetch()} />
                </div>
              ) : (
                <>
                  <MessageScrollerProvider
                    key={detail.data.id}
                    autoScroll={isLiveSession}
                    defaultScrollPosition={isLiveSession ? "end" : "start"}
                  >
                    <MessageScroller className="-mx-6 w-auto flex-1">
                      <MessageScrollerViewport className="[scrollbar-width:none]! [scrollbar-gutter:auto]! [&::-webkit-scrollbar]:hidden">
                        <MessageScrollerContent className="px-6 py-4">
                          <MessageScrollerItem
                            messageId="session-info"
                            className="flex flex-col gap-4"
                          >
                            <IdLine value={detail.data.id} />
                            <SessionStatsBar
                              taskId={taskId}
                              sessionId={detail.data.id}
                              events={detail.data.events.length}
                            />
                            <p className="flex items-center gap-1 text-xs text-muted-foreground">
                              <Clock3 className="size-3" />
                              Updated {formatTime(detail.data.lastUpdateTime)}
                            </p>
                            <Collapsible className="rounded-lg border p-2.5">
                              <CollapsibleTrigger className="flex w-full items-center gap-2 text-sm font-medium">
                                <Database className="size-4" />
                                Session state
                                <span className="ml-auto text-xs font-normal text-muted-foreground">
                                  {stateKeys} {stateKeys === 1 ? "key" : "keys"}
                                </span>
                              </CollapsibleTrigger>
                              <CollapsibleContent>
                                <div className="mt-2 min-w-0 rounded-md bg-muted/50 p-2.5">
                                  <JsonView value={detail.data.state} toolbar />
                                </div>
                              </CollapsibleContent>
                            </Collapsible>
                          </MessageScrollerItem>
                          {pairedEvents.length ? (
                            pairedEvents.map(({ event, index, responses, rawEvent }) => (
                              <MessageScrollerItem
                                key={event.id ?? index}
                                messageId={event.id ?? String(index)}
                                scrollAnchor={isLiveSession && event.author === "user"}
                              >
                                <EventCard
                                  event={event}
                                  index={index}
                                  agents={agents.data?.agents}
                                  responses={responses}
                                  rawEvent={rawEvent}
                                />
                              </MessageScrollerItem>
                            ))
                          ) : (
                            <Empty icon={<Terminal />} title="No events yet">
                              Events will appear here as the agent works.
                            </Empty>
                          )}
                        </MessageScrollerContent>
                      </MessageScrollerViewport>
                      <MessageScrollerButton />
                    </MessageScroller>
                  </MessageScrollerProvider>
                  {checkingInputSchema ? null : startInputHint ? (
                    <StructuredInputNotice message={startInputHint} />
                  ) : (
                    <SessionComposer
                      taskId={taskId}
                      defaultModel={data.defaultModel}
                      sessionId={detail.data.id}
                      running={detail.data.run?.status === "running"}
                    />
                  )}
                </>
              )}
            </>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2 pt-3 pb-2">
                <div>
                  <Overline>Execution sessions</Overline>
                  <p className="text-sm text-muted-foreground">
                    Each attempt has its own conversation.
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => void sessions.refetch()}
                  aria-label="Refresh sessions"
                  disabled={sessions.isFetching}
                >
                  <RefreshCw className={sessions.isFetching ? "animate-spin" : ""} />
                </Button>
              </div>
              <div className="-mx-6 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-6 py-3">
                {sessions.isPending ? (
                  <Loading label="Loading sessions…" />
                ) : sessions.isError ? (
                  <ErrorBox error={sessions.error} retry={() => void sessions.refetch()} />
                ) : !list.length ? (
                  <Empty icon={<Terminal />} title="The conversation starts with a run">
                    Run this task or send a message below to start a session. New sessions appear
                    automatically when the agent starts.
                  </Empty>
                ) : (
                  list.map((session, i) => {
                    const attempt = list.length - i;
                    const heading = sessionHeading(session.name);
                    return (
                      <button
                        key={session.id}
                        type="button"
                        className="flex items-center gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-muted"
                        onClick={() => selectSession(session.id)}
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-xs font-semibold text-primary tabular-nums">
                          #{attempt}
                        </span>
                        <span className="min-w-0 flex-1">
                          <strong className="block truncate text-sm">
                            {heading ?? timeAgo(session.lastUpdateTime)}
                          </strong>
                          <small className="block truncate text-muted-foreground">
                            {heading ? `${timeAgo(session.lastUpdateTime)} · ` : ""}
                            {formatTime(session.lastUpdateTime)} · {session.id.slice(0, 8)}
                          </small>
                        </span>
                        <RunBadge run={session.run} />
                        {i === 0 && <Badge variant="secondary">Latest</Badge>}
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                      </button>
                    );
                  })
                )}
              </div>
              {checkingInputSchema ? null : startInputHint ? (
                <StructuredInputNotice message={startInputHint} />
              ) : (
                <SessionComposer
                  taskId={taskId}
                  defaultModel={data.defaultModel}
                  onStarted={(newId) => {
                    setStartingId(newId);
                    selectSession(newId);
                  }}
                />
              )}
            </>
          )}
        </TabsContent>
        <TabsContent value="output" className={paneBody}>
          <LastOutput
            taskId={taskId}
            jobName={data.jobName}
            agentName={data.agentName}
            latest={latest}
            loading={sessions.isPending}
            onOpen={(id) => {
              selectSession(id);
              setTab("sessions");
            }}
          />
        </TabsContent>
        <TabsContent value="prompt" className={paneBody}>
          <div className="flex items-center justify-between gap-2">
            <Overline>Saved prompt</Overline>
            <CopyButton value={data.prompt} label="Copy prompt" />
          </div>
          <PromptPreview text={data.prompt} showCopy={false} />
        </TabsContent>
        <TabsContent value="documents" className={paneBody}>
          <TaskDocuments taskId={taskId} query={documents} />
        </TabsContent>
      </Tabs>
    </>
  );
}
