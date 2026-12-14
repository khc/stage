import type { ActionPayload } from "@a2ui/web_core/v1_0";
import { Markdown } from "@stage/ui/blocks/markdown";
import { CopyButton } from "@stage/ui/blocks/states";
import { Alert, AlertDescription, AlertTitle } from "@stage/ui/components/alert";
import { Bubble, BubbleContent } from "@stage/ui/components/bubble";
import { Button } from "@stage/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
} from "@stage/ui/components/empty";
import { Message, MessageContent } from "@stage/ui/components/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@stage/ui/components/message-scroller";
import { Spinner } from "@stage/ui/components/spinner";
import { cn } from "@stage/ui/utils";
import { Link } from "@tanstack/react-router";
import { CircleAlert, Workflow } from "lucide-react";
import { useMemo } from "react";

import { Trace, WorkingLine } from "@/components/agent-trace";
import { StageWordmark } from "@/components/stage-wordmark";
import { OutputText } from "@/features/tasks/session-parts";
import { parseJsonObject, type AgentInfo } from "@/lib/api";

import { LazyA2uiSurfaces } from "./assistant-a2ui-lazy";
import { Activity } from "./assistant-activity";
import {
  liveSubagents,
  matchDelegations,
  targetLabel,
  threadA2ui,
  turnCopyText,
  type AssistantTarget,
  type ChatTurn,
  type SubagentRun,
} from "./assistant-model";

const NO_RUNS: SubagentRun[] = [];

const STARTER_PROMPTS = [
  "Summarize what agents and tools are available in this workspace.",
  "Help me break down a multi-step research question and delegate subtasks.",
  "Analyze the document I attach and highlight the key takeaways.",
  "Draft a structured action plan and explain each step clearly.",
];

export function AssistantThread({
  turns,
  agents,
  target,
  isRunning,
  isLoadingSession,
  runError,
  childCount = 0,
  taskId,
  subagents = NO_RUNS,
  onStarterSelect,
  onA2uiAction,
}: {
  turns: ChatTurn[];
  agents?: AgentInfo[];
  target?: AssistantTarget;
  isRunning?: boolean;
  isLoadingSession?: boolean;
  // Why the latest run failed. A run can fail before the agent writes any event, so without this the
  // chat would look empty.
  runError?: string;
  childCount?: number;
  taskId?: string;
  // The tasks this chat's session delegated to; each delegation step shows the run it started.
  subagents?: SubagentRun[];
  onStarterSelect: (prompt: string) => void;
  // A click on an agent's surface; ignored while a run is going.
  onA2uiAction?: (action: ActionPayload) => void;
}) {
  // Every delegation of the thread is paired at once, so a request repeated in two turns takes two runs.
  const pairs = useMemo(
    () =>
      matchDelegations(
        turns.flatMap((turn) => (turn.kind === "assistant" ? turn.tools : [])),
        subagents,
      ),
    [turns, subagents],
  );
  const live = useMemo(() => liveSubagents(subagents), [subagents]);

  // Turns already there (a message just sent) are shown rather than hidden behind the spinner.
  if (isLoadingSession && !turns.length) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
        <Spinner />
        Loading conversation…
      </div>
    );
  }

  if (!turns.length && !isRunning && !runError) {
    const defaultLabel = target ? targetLabel(target) : "orchestrator";
    return (
      <Empty className="min-h-0 [scrollbar-width:none] justify-center-safe overflow-y-auto px-4 md:px-6 [&::-webkit-scrollbar]:hidden">
        <EmptyMedia className="mb-0 w-full max-w-3xl" aria-hidden>
          <StageWordmark />
        </EmptyMedia>
        <EmptyHeader className="mt-12 sm:mt-26">
          <EmptyDescription>
            Start a conversation powered by{" "}
            <span className="font-medium text-foreground">{defaultLabel}</span> by default. Attach
            documents or switch agents anytime below.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="max-w-2xl">
          <div className="grid w-full gap-2 sm:grid-cols-2">
            {STARTER_PROMPTS.map((prompt) => (
              <Button
                key={prompt}
                variant="outline"
                className="h-auto justify-start py-2.5 text-left whitespace-normal"
                onClick={() => onStarterSelect(prompt)}
              >
                {prompt}
              </Button>
            ))}
          </div>
        </EmptyContent>
      </Empty>
    );
  }

  const lastTurn = turns.at(-1);
  const surfaceMessages = threadA2ui(turns);
  const showWorkingIndicator =
    isRunning && (!lastTurn || lastTurn.kind === "user" || !lastTurn.textSegments.length);

  return (
    <MessageScrollerProvider autoScroll>
      <MessageScroller className="min-h-0 flex-1">
        <MessageScrollerViewport className="[scrollbar-width:none]! [scrollbar-gutter:auto]! [&::-webkit-scrollbar]:hidden">
          <MessageScrollerContent className="mx-auto w-full max-w-3xl gap-6 px-4 py-6 md:px-6">
            {childCount > 0 && taskId && (
              <div className="flex items-center justify-center">
                <Link
                  to="/tasks/$taskId"
                  params={{ taskId }}
                  className="inline-flex items-center gap-1.5 rounded-full border bg-muted/40 px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  <Workflow className="size-3.5 text-primary" />
                  {childCount} delegated {childCount === 1 ? "subtask" : "subtasks"} · Inspect in
                  Tasks
                </Link>
              </div>
            )}
            {turns.map((turn, index) => {
              const isLast = index === turns.length - 1;
              if (turn.kind === "user") {
                return (
                  <MessageScrollerItem key={turn.id} messageId={turn.id} scrollAnchor>
                    <Message align="end">
                      <MessageContent>
                        <Bubble align="end" variant="tinted">
                          <BubbleContent className="rounded-2xl px-4 py-2.5 text-[0.9375rem] leading-relaxed whitespace-pre-wrap">
                            {turn.text}
                          </BubbleContent>
                        </Bubble>
                      </MessageContent>
                    </Message>
                  </MessageScrollerItem>
                );
              }

              const schema = agents?.find((a) => a.name === turn.author)?.outputSchema;
              const copyValue = turnCopyText(turn);
              return (
                <MessageScrollerItem key={turn.id} messageId={turn.id}>
                  <Message align="start" className="items-start gap-3">
                    <img
                      src="/stage.svg"
                      alt=""
                      aria-hidden
                      className="mt-[3.75px] size-5 shrink-0"
                    />
                    <MessageContent className="gap-3 pt-0.75">
                      <Activity
                        turn={turn}
                        active={isLast && isRunning}
                        pairs={pairs}
                        live={live}
                      />
                      {turn.textSegments.map((segment, segIdx) =>
                        parseJsonObject(segment) ? (
                          // Text segments have no id and only grow at the end, so the index is a stable key.
                          // oxlint-disable-next-line react/no-array-index-key
                          <OutputText key={segIdx} text={segment} schema={schema} />
                        ) : (
                          <Markdown
                            // oxlint-disable-next-line react/no-array-index-key
                            key={segIdx}
                            className={cn(
                              "text-[0.9375rem] leading-relaxed text-foreground",
                              "[&_p]:my-2.5 [&_pre]:rounded-xl [&_pre]:p-3",
                            )}
                          >
                            {segment}
                          </Markdown>
                        ),
                      )}
                      {turn.a2ui.length > 0 && (
                        <LazyA2uiSurfaces
                          messages={surfaceMessages}
                          own={turn.a2ui}
                          onAction={onA2uiAction}
                          running={isRunning}
                        />
                      )}
                      {turn.errorMessage && (
                        <Alert variant="destructive">
                          <CircleAlert />
                          <AlertTitle>Assistant error</AlertTitle>
                          <AlertDescription>{turn.errorMessage}</AlertDescription>
                        </Alert>
                      )}
                      {copyValue && (
                        <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover/message:opacity-100 focus-within:opacity-100">
                          <CopyButton value={copyValue} label="Copy response" />
                        </div>
                      )}
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
              );
            })}
            {runError &&
              !isRunning &&
              !(lastTurn?.kind === "assistant" && lastTurn.errorMessage) && (
                <Alert variant="destructive">
                  <CircleAlert />
                  <AlertTitle>Run failed</AlertTitle>
                  <AlertDescription>{runError}</AlertDescription>
                </Alert>
              )}
            {showWorkingIndicator && (
              <MessageScrollerItem messageId="assistant-working">
                <Message align="start" className="items-center gap-3">
                  <img src="/stage.svg" alt="" aria-hidden className="size-5 shrink-0" />
                  <MessageContent>
                    <Trace>
                      <WorkingLine label="Working on it" />
                    </Trace>
                  </MessageContent>
                </Message>
              </MessageScrollerItem>
            )}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  );
}
