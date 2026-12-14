import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExternalLink, History, Plus } from "lucide-react";

import { IdBadge } from "@stage/ui/blocks/states";
import { Button } from "@stage/ui/components/button";
import { api, taskTitle } from "@/lib/api";
import { requestNewChat, useNav } from "@/lib/nav";

import { targetKey } from "./assistant-model";
import { useAssistantTargets } from "./use-assistant-chat";

// The open chat's task; the chat page reads the same query, so one request serves both.
const useChatTask = (chatId?: string) =>
  useQuery({ queryKey: ["task", chatId], queryFn: () => api.task(chatId!), enabled: !!chatId });

// The page title: the open conversation's, shown as the last breadcrumb.
export function AssistantCrumb({ chatId }: { chatId?: string }) {
  const task = useChatTask(chatId);
  return (
    <h1 className="min-w-0 truncate text-sm font-medium text-foreground">
      {chatId && task.data ? taskTitle(task.data) : "New conversation"}
    </h1>
  );
}

// What the shell's top bar holds on the Assistant: who answers, a link to the task, the history and New chat.
export function AssistantHeaderActions({ chatId }: { chatId?: string }) {
  const { openHistory } = useNav();
  const task = useChatTask(chatId);
  const { options } = useAssistantTargets();
  const target = task.data?.jobName
    ? { jobName: task.data.jobName, agentName: task.data.agentName }
    : undefined;
  const option = target && options.find((candidate) => candidate.id === targetKey(target));
  const label = option
    ? option.agentName
      ? option.label
      : option.jobLabel
    : (target?.agentName ?? target?.jobName);

  return (
    <>
      {chatId && label && (
        <IdBadge
          variant="secondary"
          className="hidden text-xs lg:inline-flex"
          icon={<img src="/stage.svg" alt="" aria-hidden className="size-3.5" />}
          label={label}
          systemId={target?.agentName ?? target?.jobName}
          title={option?.description}
        />
      )}
      {chatId && (
        <Button
          variant="ghost"
          size="sm"
          nativeButton={false}
          className="hidden text-muted-foreground sm:inline-flex"
          render={<Link to="/tasks/$taskId" params={{ taskId: chatId }} />}
        >
          Open task
          <ExternalLink data-icon="inline-end" />
        </Button>
      )}
      <Button
        variant="outline"
        size="icon-sm"
        aria-label="Conversations"
        title="Conversations"
        onClick={() => void openHistory()}
      >
        <History />
      </Button>
      <Button size="sm" nativeButton={false} render={<Link to="/" />} onClick={requestNewChat}>
        <Plus />
        <span className="max-sm:sr-only">New chat</span>
      </Button>
    </>
  );
}
