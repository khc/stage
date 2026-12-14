import { ConfirmDelete } from "@stage/ui/blocks/confirm-delete";
import { PaneHeader, paneBody } from "@stage/ui/blocks/pane";
import { ResizableSheetContent } from "@stage/ui/blocks/resizable-sheet";
import { Badge } from "@stage/ui/components/badge";
import { Input } from "@stage/ui/components/input";
import { Sheet } from "@stage/ui/components/sheet";
import { cn } from "@stage/ui/utils";
import { useQueryClient } from "@tanstack/react-query";
import { History, MessageSquare, Search } from "lucide-react";
import { useMemo, useState } from "react";

import { agentLabel, api, taskTitle, timeAgo, type Task } from "@/lib/api";
import { useNav } from "@/lib/nav";
import { useTasks } from "@/lib/queries";

import {
  childTaskCountMap,
  filterChats,
  groupChatsByRecency,
  rootChatTasks,
  textChatTasks,
} from "./assistant-model";
import { useAssistantTargets } from "./use-assistant-chat";

// Past conversations in a pane, like the task and job details, so the chat keeps the whole width.
export function ConversationsSheet({ open, chatId }: { open: boolean; chatId?: string }) {
  const { closeHistory } = useNav();
  return (
    <Sheet open={open} onOpenChange={(next) => !next && void closeHistory()}>
      <ResizableSheetContent label="conversations" className="gap-0">
        <Conversations chatId={chatId} />
      </ResizableSheetContent>
    </Sheet>
  );
}

function Conversations({ chatId }: { chatId?: string }) {
  const { openAssistant } = useNav();
  const queryClient = useQueryClient();
  const { agentsByJob } = useAssistantTargets();
  const tasksQuery = useTasks();
  const [search, setSearch] = useState("");

  const allTasks = tasksQuery.data?.tasks;
  const chats = useMemo(
    () => textChatTasks(rootChatTasks(allTasks ?? []), agentsByJob),
    [allTasks, agentsByJob],
  );
  const childCounts = useMemo(() => childTaskCountMap(allTasks ?? []), [allTasks]);
  const matching = useMemo(() => filterChats(chats, search), [chats, search]);
  const groups = useMemo(() => groupChatsByRecency(matching), [matching]);

  const agentOf = (task: Task) => {
    const agent = agentsByJob[task.jobName ?? ""]?.find((a) => a.name === task.agentName);
    return agent ? agentLabel(agent) : (task.agentName ?? task.jobName);
  };

  const handleDeleted = (deletedId: string) => {
    queryClient.removeQueries({ queryKey: ["task", deletedId] });
    queryClient.removeQueries({ queryKey: ["sessions", deletedId] });
    queryClient.removeQueries({ queryKey: ["documents", deletedId] });
    void queryClient.invalidateQueries({ queryKey: ["tasks"] });
    if (chatId === deletedId) void openAssistant();
  };

  return (
    <>
      <PaneHeader icon={<History />} title="Conversations">
        <div className="relative w-full">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input
            aria-label="Search conversations"
            placeholder="Search conversations…"
            className="pl-8"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </PaneHeader>
      <div className={cn(paneBody, "min-h-0 flex-1 border-t")}>
        {!groups.length ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            {chats.length ? "No matching conversations." : "Your conversations appear here."}
          </p>
        ) : (
          groups.map((group) => (
            <section key={group.label} aria-label={group.label} className="flex flex-col gap-1">
              <h2 className="text-xs font-medium text-muted-foreground">{group.label}</h2>
              {group.tasks.map((task) => {
                const active = task.taskId === chatId;
                const subtasks = childCounts.get(task.taskId) ?? 0;
                return (
                  <div
                    key={task.taskId}
                    className={cn(
                      "flex items-center gap-3 rounded-lg border p-3 transition-colors",
                      active ? "bg-accent text-accent-foreground" : "hover:bg-muted/40",
                    )}
                  >
                    <button
                      type="button"
                      aria-current={active || undefined}
                      onClick={() => void openAssistant(task.taskId)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                        <MessageSquare className="size-4" />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <strong className="truncate text-sm font-medium">{taskTitle(task)}</strong>
                        <small className="truncate text-xs text-muted-foreground">
                          {[agentOf(task), task.lastUpdateTime && timeAgo(task.lastUpdateTime)]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      </span>
                      {subtasks > 0 && (
                        <Badge variant="secondary" className="h-5 px-1.5 text-xs">
                          {subtasks}
                        </Badge>
                      )}
                    </button>
                    <ConfirmDelete
                      size="icon-xs"
                      label="Delete conversation"
                      question={`Delete "${taskTitle(task)}"${subtasks ? ` and its ${subtasks} subtask${subtasks === 1 ? "" : "s"}` : ""}?`}
                      remove={() => api.deleteTask(task.taskId)}
                      onDeleted={() => handleDeleted(task.taskId)}
                    />
                  </div>
                );
              })}
            </section>
          ))
        )}
      </div>
    </>
  );
}
