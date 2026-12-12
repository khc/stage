import { freeTextInputHint } from "@/features/tasks/session-parts";
import {
  agentLabel,
  jobLabel,
  parseJsonObject,
  shortJobName,
  taskTitle,
  type AgentInfo,
  type Job,
  type RunMode,
  type SessionEvent,
  type Task,
} from "@/lib/api";
import { toolError } from "@/lib/tool-result";

import { userTurnText } from "./a2ui-action";

export const isQuickServiceAvailable = (jobs: Job[], jobName?: string): boolean =>
  !!jobName && !!jobs.find((job) => shortJobName(job) === jobName)?.quickService;

export const resolveEffectiveRunMode = (mode: RunMode, serviceAvailable: boolean): RunMode =>
  serviceAvailable ? mode : "workflow";

export type AssistantTarget = {
  jobName: string;
  agentName?: string;
};

// A target saved in the settings, as long as its job (and, once loaded, its agent) still exists.
export function resolveSavedTarget(
  saved: AssistantTarget | undefined,
  jobs: Job[],
  agentsByJob: Record<string, AgentInfo[]> = {},
): AssistantTarget | undefined {
  if (!saved || !jobs.some((job) => shortJobName(job) === saved.jobName)) return undefined;
  const agents = agentsByJob[saved.jobName];
  if (saved.agentName && agents && !agents.some((agent) => agent.name === saved.agentName))
    return undefined;
  return saved;
}

// What the user sees for a target: the agent's name, or the job's when the target is the job itself.
export const targetLabel = ({ jobName, agentName }: AssistantTarget): string =>
  agentName ?? jobName;

export type AssistantTargetOption = AssistantTarget & {
  id: string;
  label: string;
  // How the job is titled in the agent select's group heading.
  jobLabel: string;
  description?: string;
  isOrchestrator: boolean;
  unsupportedHint?: string;
};

export type ToolActivity = {
  id: string;
  name: string;
  args?: unknown;
  response?: unknown;
  pending: boolean;
};

// The tool an agent calls to show a surface: RENDER_UI_TOOL of @stage/tools/render-ui, which this app
// does not depend on (a test ties the two). The chat shows its surface, not the call.
export const RENDER_UI_TOOL = "render_ui";

// The A2UI messages a tool result carries; none for an error result.
export const surfaceMessages = (toolName: string, response: unknown): unknown[] | undefined => {
  if (toolName !== RENDER_UI_TOOL || typeof response !== "object" || response === null)
    return undefined;
  const { messages } = response as { messages?: unknown };
  return Array.isArray(messages) && messages.length ? messages : undefined;
};

export type ChatTurn =
  | {
      id: string;
      kind: "user";
      text: string;
      timestamp?: number;
    }
  | {
      id: string;
      kind: "assistant";
      author?: string;
      textSegments: string[];
      tools: ToolActivity[];
      thoughts: string[];
      // The A2UI messages the turn's agent sent, in order.
      a2ui: unknown[];
      errorMessage?: string;
      timestamp?: number;
    };

// Every A2UI message of a thread: a later turn can update a surface an earlier turn created.
export const threadA2ui = (turns: readonly ChatTurn[]): unknown[] =>
  turns.flatMap((turn) => (turn.kind === "assistant" ? turn.a2ui : []));

export const targetKey = (target: AssistantTarget): string =>
  JSON.stringify([target.jobName, target.agentName ?? null]);

export const parseTargetKey = (key: string): AssistantTarget | undefined => {
  try {
    const parsed: unknown = JSON.parse(key);
    if (!Array.isArray(parsed) || typeof parsed[0] !== "string" || !parsed[0]) return undefined;
    const agentName = typeof parsed[1] === "string" && parsed[1] ? parsed[1] : undefined;
    return { jobName: parsed[0], ...(agentName && { agentName }) };
  } catch {
    return undefined;
  }
};

const isExactOrchestrator = (name: string) => /^orchestrator$/i.test(name);
const isOrchestratorLike = (name: string) => /orchestrator/i.test(name);

// Resolves the default assistant target in priority order:
// 1. Exact job "orchestrator" (using its exact "orchestrator" agent if registered)
// 2. Any job with a registered agent matching /^orchestrator$/i, else /orchestrator/i
// 3. Any job whose name matches /orchestrator/i
// 4. Fallback to the first named job
export function resolveDefaultTarget(
  jobs: Job[],
  agentsByJob: Record<string, AgentInfo[]> = {},
): AssistantTarget | undefined {
  const namedJobs = jobs
    .filter((job) => !!job.name)
    .map((job) => ({ job, jobName: shortJobName(job) }));
  if (!namedJobs.length) return undefined;

  const exactJob = namedJobs.find(({ jobName }) => isExactOrchestrator(jobName));
  if (exactJob) {
    const exactAgent = (agentsByJob[exactJob.jobName] ?? []).find((a) =>
      isExactOrchestrator(a.name),
    );
    return {
      jobName: exactJob.jobName,
      ...(exactAgent && { agentName: exactAgent.name }),
    };
  }

  for (const { jobName } of namedJobs) {
    const exactAgent = (agentsByJob[jobName] ?? []).find((a) => isExactOrchestrator(a.name));
    if (exactAgent) return { jobName, agentName: exactAgent.name };
  }

  for (const { jobName } of namedJobs) {
    const similarAgent = (agentsByJob[jobName] ?? []).find((a) => isOrchestratorLike(a.name));
    if (similarAgent) return { jobName, agentName: similarAgent.name };
  }

  const similarJob = namedJobs.find(({ jobName }) => isOrchestratorLike(jobName));
  if (similarJob) return { jobName: similarJob.jobName };

  return { jobName: namedJobs[0]!.jobName };
}

export function buildTargetOptions(
  jobs: Job[],
  agentsByJob: Record<string, AgentInfo[]> = {},
): AssistantTargetOption[] {
  const options: AssistantTargetOption[] = [];
  const defaultTarget = resolveDefaultTarget(jobs, agentsByJob);
  const defaultId = defaultTarget ? targetKey(defaultTarget) : undefined;

  for (const job of jobs) {
    if (!job.name) continue;
    const jobName = shortJobName(job);
    const agents = agentsByJob[jobName] ?? [];
    // A job with registered agents is reached through them; only one without any is listed itself.
    if (!agents.length) {
      const jobTarget: AssistantTarget = { jobName };
      const jobId = targetKey(jobTarget);
      options.push({
        ...jobTarget,
        id: jobId,
        label: targetLabel(jobTarget),
        jobLabel: jobLabel(job),
        isOrchestrator: isOrchestratorLike(jobName) || jobId === defaultId,
      });
    }

    for (const agent of agents) {
      const target: AssistantTarget = { jobName, agentName: agent.name };
      const id = targetKey(target);
      options.push({
        ...target,
        id,
        label: agentLabel(agent),
        jobLabel: jobLabel(job),
        description: agent.description,
        isOrchestrator: isOrchestratorLike(agent.name) || id === defaultId,
        unsupportedHint: freeTextInputHint(agent.inputSchema),
      });
    }
  }

  return options.toSorted((a, b) => {
    if (a.id === defaultId) return -1;
    if (b.id === defaultId) return 1;
    if (a.isOrchestrator !== b.isOrchestrator) return a.isOrchestrator ? -1 : 1;
    return 0;
  });
}

// Only chat agents are choosable, so structured-input ones are left out unless already selected.
export const chatTargetChoices = (
  options: AssistantTargetOption[],
  selectedId: string | null,
): AssistantTargetOption[] =>
  options.filter((option) => !option.unsupportedHint || option.id === selectedId);

// The orchestrator calls a registered agent as a tool named "<job>__<agent>"; that call is a subagent run.
export const parseDelegation = (toolName: string): { job: string; agent: string } | undefined => {
  const at = toolName.indexOf("__");
  return at > 0 && at < toolName.length - 2
    ? { job: toolName.slice(0, at), agent: toolName.slice(at + 2) }
    : undefined;
};

// A task an agent delegated from this chat's session, with its newest session.
export type SubagentRun = {
  taskId: string;
  sessionId: string;
  jobName: string;
  agentName: string;
  prompt: string;
  startedAt: number;
  running: boolean;
};

// The request a delegation tool call carries (the one argument of `<job>__<agent>`).
export const delegationRequest = (args: unknown): string | undefined => {
  const request = (args as { request?: unknown } | null | undefined)?.request;
  return typeof request === "string" ? request : undefined;
};

const failedCall = ({ response }: ToolActivity) => toolError(response) !== undefined;

// Pairs each delegation with the run of the same job, agent and request. `tools` are the calls of every
// assistant turn in thread order, so a request repeated in two turns takes two runs, earliest first.
// A call that failed is paired last: its retry with the same request is the one that started the run.
export const matchDelegations = (
  tools: ToolActivity[],
  runs: SubagentRun[],
): Map<string, SubagentRun> => {
  const unused = runs.toSorted((a, b) => a.startedAt - b.startedAt);
  const pairs = new Map<string, SubagentRun>();
  for (const tool of [...tools.filter((t) => !failedCall(t)), ...tools.filter(failedCall)]) {
    const delegation = parseDelegation(tool.name);
    const request = delegationRequest(tool.args)?.trim();
    if (!delegation || request === undefined) continue;
    const at = unused.findIndex(
      (run) =>
        run.jobName === delegation.job &&
        run.agentName === delegation.agent &&
        run.prompt.trim() === request,
    );
    if (at >= 0) pairs.set(tool.id, unused.splice(at, 1)[0]!);
  }
  return pairs;
};

// A call with no result yet is running while its turn is, and interrupted once the turn has ended. A
// delegation also keeps running while its paired run does (pass `run` for delegations only).
export const stepState = (
  tool: ToolActivity,
  active: boolean,
  run?: SubagentRun,
): { pending: boolean; interrupted: boolean } => {
  const running = active || !!run?.running;
  return { pending: tool.pending && running, interrupted: tool.pending && !running };
};

// Browsers hold about 6 event streams per origin and the chat itself uses two.
export const LIVE_SUBAGENTS = 3;

// The task ids of the running runs that may stream at once: the earliest started.
export const liveSubagents = (runs: SubagentRun[]): Set<string> =>
  new Set(
    runs
      .filter((run) => run.running)
      .toSorted((a, b) => a.startedAt - b.startedAt)
      .slice(0, LIVE_SUBAGENTS)
      .map((run) => run.taskId),
  );

// What an open delegation step shows of its run: the stream, or a link to the task when too many run.
export const subagentView = (run: SubagentRun, live: Set<string>): "stream" | "link" =>
  run.running && !live.has(run.taskId) ? "link" : "stream";

export const rootChatTasks = (tasks: Task[]): Task[] => tasks.filter((task) => !task.parentTaskId);

// Conversations are tasks whose agent takes free text; a task of a structured-input agent is not one.
export const textChatTasks = (tasks: Task[], agentsByJob: Record<string, AgentInfo[]>): Task[] =>
  tasks.filter((task) => {
    const agent = agentsByJob[task.jobName ?? ""]?.find((a) => a.name === task.agentName);
    return !agent || !freeTextInputHint(agent.inputSchema);
  });

// The chats whose title, job or agent name contains the query, ignoring case; a blank query keeps all.
export const filterChats = (tasks: Task[], query: string) => {
  const needle = query.trim().toLowerCase();
  if (!needle) return tasks;
  return tasks.filter((task) =>
    `${taskTitle(task)} ${task.jobName ?? ""} ${task.agentName ?? ""}`
      .toLowerCase()
      .includes(needle),
  );
};

export type ChatGroup = { label: string; tasks: Task[] };

const DAY_MS = 86_400_000;

// Conversations newest first, in day buckets; ones without a session yet fall into "Earlier".
export const groupChatsByRecency = (tasks: Task[], now = Date.now()): ChatGroup[] => {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const buckets: [string, number][] = [
    ["Today", midnight],
    ["Yesterday", midnight - DAY_MS],
    ["Previous 7 days", midnight - 7 * DAY_MS],
    ["Earlier", -Infinity],
  ];
  const sorted = tasks.toSorted((a, b) => (b.lastUpdateTime ?? 0) - (a.lastUpdateTime ?? 0));
  return buckets
    .map(([label, from], i) => ({
      label,
      tasks: sorted.filter((task) => {
        const time = task.lastUpdateTime ?? -Infinity;
        return time >= from && time < (buckets[i - 1]?.[1] ?? Infinity);
      }),
    }))
    .filter((group) => group.tasks.length > 0);
};

export function childTaskCountMap(tasks: Task[]): Map<string, number> {
  const childrenByParent = new Map<string, string[]>();
  for (const task of tasks) {
    if (!task.parentTaskId || task.parentTaskId === task.taskId) continue;
    const list = childrenByParent.get(task.parentTaskId) ?? [];
    list.push(task.taskId);
    childrenByParent.set(task.parentTaskId, list);
  }

  const counts = new Map<string, number>();
  for (const task of tasks) {
    if (task.parentTaskId) continue;
    const seen = new Set([task.taskId]);
    const queue = [task.taskId];
    while (queue.length) {
      const id = queue.shift()!;
      for (const childId of childrenByParent.get(id) ?? []) {
        if (!seen.has(childId)) {
          seen.add(childId);
          queue.push(childId);
        }
      }
    }
    if (seen.size > 1) counts.set(task.taskId, seen.size - 1);
  }
  return counts;
}

export function toChatTitle(message: string): string {
  const firstLine = message
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .find(Boolean);
  if (!firstLine) return "New chat";
  return firstLine.length > 60 ? `${firstLine.slice(0, 59).trimEnd()}…` : firstLine;
}

export function groupChatTurns(events: SessionEvent[]): ChatTurn[] {
  const turns: ChatTurn[] = [];
  let currentAssistant: Extract<ChatTurn, { kind: "assistant" }> | null = null;

  const flushAssistant = () => {
    if (currentAssistant) {
      turns.push(currentAssistant);
      currentAssistant = null;
    }
  };

  for (let i = 0; i < events.length; i++) {
    const event = events[i]!;
    const parts = event.content?.parts ?? [];
    const isUser = event.author === "user" || event.content?.role === "user";

    if (isUser) {
      const text = parts
        .filter((part) => !part.functionResponse && part.text != null)
        .map((part) => part.text!)
        .join("\n")
        .trim();
      if (text) {
        flushAssistant();
        turns.push({
          id: event.id ?? `user-${i}`,
          kind: "user",
          text: userTurnText(text),
          timestamp: event.timestamp,
        });
        continue;
      }
      // A user-role event carrying only functionResponse belongs to the active assistant turn.
      if (!parts.some((part) => part.functionResponse)) continue;
    }

    if (!currentAssistant) {
      currentAssistant = {
        id: event.id ?? `assistant-${i}`,
        kind: "assistant",
        author: event.author,
        textSegments: [],
        tools: [],
        thoughts: [],
        a2ui: [],
        timestamp: event.timestamp,
      };
    }

    if (event.author && !isUser) currentAssistant.author = event.author;
    if (event.timestamp != null) currentAssistant.timestamp = event.timestamp;
    if (event.errorMessage) {
      currentAssistant.errorMessage = currentAssistant.errorMessage
        ? `${currentAssistant.errorMessage}\n${event.errorMessage}`
        : event.errorMessage;
    }

    for (const part of parts) {
      if (part.thought && part.text) {
        const thought = part.text.trim();
        if (thought) currentAssistant.thoughts.push(thought);
      } else if (part.text != null && !part.thought) {
        if (part.text.trim()) currentAssistant.textSegments.push(part.text);
      }

      if (part.functionCall && part.functionCall.name !== RENDER_UI_TOOL) {
        currentAssistant.tools.push({
          id: `${event.id ?? i}-tool-${currentAssistant.tools.length}`,
          name: part.functionCall.name ?? "Tool",
          args: part.functionCall.args,
          pending: true,
        });
      }

      if (part.functionResponse) {
        const name = part.functionResponse.name ?? "Tool";
        if (name === RENDER_UI_TOOL) {
          currentAssistant.a2ui.push(
            ...(surfaceMessages(name, part.functionResponse.response) ?? []),
          );
          continue;
        }
        const pendingIndex = currentAssistant.tools.findLastIndex(
          (tool) => tool.pending && tool.name === name,
        );
        if (pendingIndex >= 0) {
          currentAssistant.tools[pendingIndex] = {
            ...currentAssistant.tools[pendingIndex]!,
            response: part.functionResponse.response,
            pending: false,
          };
        } else {
          currentAssistant.tools.push({
            id: `${event.id ?? i}-tool-${currentAssistant.tools.length}`,
            name,
            response: part.functionResponse.response,
            pending: false,
          });
        }
      }
    }
  }

  flushAssistant();
  return turns;
}

export function turnCopyText(turn: Extract<ChatTurn, { kind: "assistant" }>): string {
  return turn.textSegments
    .map((segment) => {
      const obj = parseJsonObject(segment);
      if (obj) {
        for (const key of ["answer", "response", "text"] as const) {
          if (typeof obj[key] === "string" && obj[key].trim()) return obj[key];
        }
      }
      return segment;
    })
    .filter((segment) => segment.trim().length > 0)
    .join("\n\n");
}
