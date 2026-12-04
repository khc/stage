import { Link } from "@tanstack/react-router";
import { Workflow } from "lucide-react";

import { ReasoningTrace, SubagentTrace, ToolTrace, Trace } from "@/components/agent-trace";
import { Markdown } from "@/components/markdown";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import { parseDelegation, subagentView, type ChatTurn, type SubagentRun } from "./assistant-model";
import { useAgUiSession } from "./use-ag-ui-session";

type AssistantTurn = Extract<ChatTurn, { kind: "assistant" }>;

const NO_LIVE = new Set<string>();

// What a sub-agent did, streamed from its own session: its steps and its reply, as in the chat.
function SubagentStream({ run }: { run: SubagentRun }) {
  const { turns, run: streamed } = useAgUiSession(run.taskId, run.sessionId);
  const running = streamed ? streamed.status === "running" : run.running;
  const assistantTurns = turns.filter((turn): turn is AssistantTurn => turn.kind === "assistant");
  return (
    <div className="flex flex-col gap-3">
      {assistantTurns.map((turn, index) => (
        <div key={turn.id} className="flex flex-col gap-2">
          <Activity turn={turn} active={running && index === assistantTurns.length - 1} />
          {turn.textSegments.map((segment, i) => (
            // Text segments have no id and only grow at the end, so the index is a stable key.
            // oxlint-disable-next-line react/no-array-index-key
            <Markdown key={i} className="text-sm">
              {segment}
            </Markdown>
          ))}
          {turn.errorMessage && (
            <Alert variant="destructive">
              <AlertTitle>Sub-agent error</AlertTitle>
              <AlertDescription>{turn.errorMessage}</AlertDescription>
            </Alert>
          )}
        </div>
      ))}
    </div>
  );
}

// An open delegation step shows the run's stream, or a link to its task when too many runs are going.
function SubagentWork({ run, live }: { run: SubagentRun; live: Set<string> }) {
  if (subagentView(run, live) === "stream") return <SubagentStream run={run} />;
  return (
    <Button
      variant="outline"
      size="sm"
      className="w-fit"
      nativeButton={false}
      render={<Link to="/tasks/$taskId" params={{ taskId: run.taskId }} />}
    >
      <Workflow />
      Follow in Tasks
    </Button>
  );
}

// What the agent did in a turn: its thinking, then each tool call, as one Trace. A delegation with a
// paired run shows what that run did inside its step.
export function Activity({
  turn,
  active,
  pairs,
  live = NO_LIVE,
}: {
  turn: AssistantTurn;
  active?: boolean;
  pairs?: Map<string, SubagentRun>;
  live?: Set<string>;
}) {
  if (!turn.tools.length && !turn.thoughts.length) return null;
  const waiting = !!active && !turn.textSegments.length;
  return (
    <Trace>
      {turn.thoughts.map((thought, i) => (
        <ReasoningTrace
          // Thoughts have no id and only grow at the end, so the index is a stable key.
          // oxlint-disable-next-line react/no-array-index-key
          key={`thought-${i}`}
          text={thought}
          running={waiting && !turn.tools.length && i === turn.thoughts.length - 1}
        />
      ))}
      {turn.tools.map((tool) => {
        const delegation = parseDelegation(tool.name);
        const run = pairs?.get(tool.id);
        return delegation ? (
          <SubagentTrace
            key={tool.id}
            {...delegation}
            args={tool.args}
            response={tool.response}
            pending={tool.pending}
          >
            {run && <SubagentWork run={run} live={live} />}
          </SubagentTrace>
        ) : (
          <ToolTrace
            key={tool.id}
            name={tool.name}
            args={tool.args}
            response={tool.response}
            pending={tool.pending}
          />
        );
      })}
    </Trace>
  );
}
