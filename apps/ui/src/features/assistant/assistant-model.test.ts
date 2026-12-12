import { expect, test } from "bun:test";

import type { AgentInfo, Job, SessionEvent, Task } from "@/lib/api";

import {
  buildTargetOptions,
  chatTargetChoices,
  filterChats,
  groupChatsByRecency,
  childTaskCountMap,
  groupChatTurns,
  isQuickServiceAvailable,
  liveSubagents,
  matchDelegations,
  parseDelegation,
  parseTargetKey,
  resolveDefaultTarget,
  resolveEffectiveRunMode,
  resolveSavedTarget,
  rootChatTasks,
  textChatTasks,
  stepState,
  subagentView,
  type SubagentRun,
  type ToolActivity,
  targetKey,
  targetLabel,
  threadA2ui,
  toChatTitle,
  turnCopyText,
} from "./assistant-model";

const job = (shortName: string, extra: Partial<Job> = {}): Job => ({
  name: `projects/p/locations/l/jobs/${shortName}`,
  ...extra,
});

test("resolveDefaultTarget prioritizes exact orchestrator job and agent", () => {
  expect(
    resolveDefaultTarget([job("worker"), job("orchestrator")], {
      worker: [{ name: "orchestrator" }],
      orchestrator: [{ name: "helper" }, { name: "Orchestrator" }],
    }),
  ).toEqual({ jobName: "orchestrator", agentName: "Orchestrator" });

  expect(resolveDefaultTarget([job("worker"), job("orchestrator")], {})).toEqual({
    jobName: "orchestrator",
  });
});

test("resolveDefaultTarget falls back to orchestrator agent, then orchestrator-like job, then first job", () => {
  expect(
    resolveDefaultTarget([job("alpha"), job("beta")], {
      beta: [{ name: "my-orchestrator" }],
    }),
  ).toEqual({ jobName: "beta", agentName: "my-orchestrator" });

  expect(
    resolveDefaultTarget([job("alpha"), job("beta")], {
      alpha: [{ name: "my-orchestrator" }],
      beta: [{ name: "orchestrator" }],
    }),
  ).toEqual({ jobName: "beta", agentName: "orchestrator" });

  expect(resolveDefaultTarget([job("alpha"), job("stage-orchestrator")], {})).toEqual({
    jobName: "stage-orchestrator",
  });

  expect(resolveDefaultTarget([job("alpha"), job("beta")], {})).toEqual({
    jobName: "alpha",
  });

  expect(resolveDefaultTarget([], {})).toBeUndefined();
});

test("buildTargetOptions places the orchestrator default first and marks structured-input agents", () => {
  const agentsByJob: Record<string, AgentInfo[]> = {
    worker: [
      {
        name: "structured-agent",
        inputSchema: { type: "object", properties: { query: { type: "string" } } },
      },
    ],
    orchestrator: [{ name: "orchestrator", description: "Main coordinator" }],
  };

  const options = buildTargetOptions([job("worker"), job("orchestrator")], agentsByJob);
  expect(options[0]).toMatchObject({
    jobName: "orchestrator",
    agentName: "orchestrator",
    isOrchestrator: true,
  });
  const structured = options.find((o) => o.agentName === "structured-agent");
  expect(structured?.unsupportedHint).toContain("structured input");
});

test("buildTargetOptions labels agents by name only and lists a job only when it has no agents", () => {
  const options = buildTargetOptions([job("worker"), job("bare"), job("orchestrator")], {
    worker: [{ name: "haiku-poet" }, { name: "limerick-poet" }],
    orchestrator: [{ name: "orchestrator" }],
  });
  expect(options.map((o) => o.label).toSorted()).toEqual([
    "bare",
    "haiku-poet",
    "limerick-poet",
    "orchestrator",
  ]);
  expect(options.some((o) => o.label.includes("--") || o.label.includes("·"))).toBe(false);
});

test("resolveSavedTarget keeps a saved target only while its job and agent still exist", () => {
  const jobs = [job("worker")];
  const agents = { worker: [{ name: "poet" }] };
  const saved = { jobName: "worker", agentName: "poet" };
  expect(resolveSavedTarget(saved, jobs, agents)).toEqual(saved);
  expect(resolveSavedTarget(saved, jobs, {})).toEqual(saved); // agents not loaded yet
  expect(resolveSavedTarget(saved, jobs, { worker: [{ name: "other" }] })).toBeUndefined();
  expect(resolveSavedTarget(saved, [job("elsewhere")], agents)).toBeUndefined();
  expect(resolveSavedTarget(undefined, jobs, agents)).toBeUndefined();
});

test("targetLabel is the agent name, or the job name for a job-only target", () => {
  expect(targetLabel({ jobName: "stage--x--job-lcl", agentName: "poet" })).toBe("poet");
  expect(targetLabel({ jobName: "stage--x--job-lcl" })).toBe("stage--x--job-lcl");
});

test("targetKey and parseTargetKey round-trip job and agent names containing slashes or colons", () => {
  const t1 = { jobName: "team/a:job", agentName: "sub:agent/1" };
  const t2 = { jobName: "plain-job" };
  expect(parseTargetKey(targetKey(t1))).toEqual(t1);
  expect(parseTargetKey(targetKey(t2))).toEqual(t2);
  expect(parseTargetKey("not-json")).toBeUndefined();
});

test("rootChatTasks filters out delegated subtasks and childTaskCountMap counts descendants", () => {
  const tasks: Task[] = [
    { taskId: "root-1", name: "Main", prompt: "hi", jobName: "orchestrator" },
    {
      taskId: "child-1",
      name: "Sub 1",
      prompt: "sub",
      jobName: "worker",
      parentTaskId: "root-1",
    },
    {
      taskId: "grand-1",
      name: "Sub 2",
      prompt: "sub2",
      jobName: "worker",
      parentTaskId: "child-1",
    },
    { taskId: "root-2", name: "Second", prompt: "hey", jobName: "orchestrator" },
  ];

  expect(rootChatTasks(tasks).map((t) => t.taskId)).toEqual(["root-1", "root-2"]);
  const counts = childTaskCountMap(tasks);
  expect(counts.get("root-1")).toBe(2);
  expect(counts.get("root-2")).toBeUndefined();
});

test("toChatTitle formats the first non-empty line and truncates long prompts", () => {
  expect(toChatTitle("\n   Summarize   quarterly   report  \nMore details")).toBe(
    "Summarize quarterly report",
  );
  expect(toChatTitle("   ")).toBe("New chat");
  const long = "a".repeat(70);
  expect(toChatTitle(long)).toBe(`${"a".repeat(59)}…`);
});

test("groupChatTurns merges consecutive assistant events, pairs tool calls, and keeps segments discrete", () => {
  const events: SessionEvent[] = [
    { id: "e1", author: "user", content: { role: "user", parts: [{ text: "Analyze this" }] } },
    {
      id: "e2",
      author: "orchestrator",
      content: {
        role: "model",
        parts: [
          { text: "Checking documents first.", thought: true },
          { functionCall: { name: "search_docs", args: { q: "revenue" } } },
        ],
      },
    },
    {
      id: "e3",
      author: "user",
      content: {
        role: "user",
        parts: [{ functionResponse: { name: "search_docs", response: { hits: 2 } } }],
      },
    },
    {
      id: "e4",
      author: "orchestrator",
      timestamp: 1234,
      content: {
        role: "model",
        parts: [{ text: JSON.stringify({ answer: "Revenue grew 20%." }) }],
      },
    },
    {
      id: "e5",
      author: "orchestrator",
      errorMessage: "Rate limit warning",
      content: { role: "model", parts: [{ text: "Follow-up summary." }] },
    },
  ];

  const turns = groupChatTurns(events);
  expect(turns).toHaveLength(2);
  expect(turns[0]).toEqual({
    id: "e1",
    kind: "user",
    text: "Analyze this",
    timestamp: undefined,
  });

  const assistant = turns[1]!;
  expect(assistant.kind).toBe("assistant");
  if (assistant.kind === "assistant") {
    expect(assistant.thoughts).toEqual(["Checking documents first."]);
    expect(assistant.tools).toEqual([
      {
        id: "e2-tool-0",
        name: "search_docs",
        args: { q: "revenue" },
        response: { hits: 2 },
        pending: false,
      },
    ]);
    expect(assistant.textSegments).toEqual([
      '{"answer":"Revenue grew 20%."}',
      "Follow-up summary.",
    ]);
    expect(assistant.errorMessage).toBe("Rate limit warning");
    expect(turnCopyText(assistant)).toBe("Revenue grew 20%.\n\nFollow-up summary.");
  }
});

test("a tool named <job>__<agent> is a delegation to that agent", () => {
  expect(parseDelegation("knowledge-agents__imdb-assistant")).toEqual({
    job: "knowledge-agents",
    agent: "imdb-assistant",
  });
  expect(parseDelegation("search_docs")).toBeUndefined();
  expect(parseDelegation("__agent")).toBeUndefined();
  expect(parseDelegation("job__")).toBeUndefined();
});

test("isQuickServiceAvailable and resolveEffectiveRunMode enforce job quickService availability", () => {
  const jobs = [
    job("stage--orchestrator-agents--job-lcl", { quickService: true }),
    job("stage--poet-agents--job-lcl", { quickService: false }),
  ] as never;
  expect(isQuickServiceAvailable(jobs, "stage--orchestrator-agents--job-lcl")).toBe(true);
  expect(isQuickServiceAvailable(jobs, "stage--poet-agents--job-lcl")).toBe(false);
  expect(isQuickServiceAvailable(jobs, undefined)).toBe(false);
  expect(resolveEffectiveRunMode("quick", true)).toBe("quick");
  expect(resolveEffectiveRunMode("quick", false)).toBe("workflow");
  expect(resolveEffectiveRunMode("workflow", true)).toBe("workflow");
});

test("groupChatTurns collects the messages of a render_ui result and hides the tool", () => {
  const messages = [{ version: "1.0", createSurface: { surfaceId: "s1" } }];
  const events: SessionEvent[] = [
    { id: "e1", author: "user", content: { role: "user", parts: [{ text: "Show a form" }] } },
    {
      id: "e2",
      author: "assistant",
      content: {
        role: "model",
        parts: [{ functionCall: { name: "render_ui", args: { messages } } }],
      },
    },
    {
      id: "e3",
      author: "user",
      content: {
        role: "user",
        parts: [{ functionResponse: { name: "render_ui", response: { messages } } }],
      },
    },
    {
      id: "e4",
      author: "assistant",
      content: {
        role: "model",
        parts: [{ functionCall: { name: "render_ui", args: { messages: [] } } }],
      },
    },
    {
      id: "e5",
      author: "user",
      content: {
        role: "user",
        parts: [
          {
            functionResponse: { name: "render_ui", response: { error: "invalid_a2ui" } },
          },
        ],
      },
    },
  ];
  const [, turn] = groupChatTurns(events);
  expect(turn).toMatchObject({ kind: "assistant", a2ui: messages, tools: [] });
  expect(threadA2ui(groupChatTurns(events))).toEqual(messages);
});

const call = (id: string, request: unknown, name = "knowledge__imdb"): ToolActivity => ({
  id,
  name,
  args: { request },
  pending: false,
});
const run = (taskId: string, startedAt: number, extra: Partial<SubagentRun> = {}): SubagentRun => ({
  taskId,
  sessionId: `s-${taskId}`,
  jobName: "knowledge",
  agentName: "imdb",
  prompt: "find Alien",
  startedAt,
  running: false,
  ...extra,
});

test("matchDelegations pairs a delegation with the run of the same job, agent and request", () => {
  const pairs = matchDelegations([call("t1", " find Alien ")], [run("a", 1)]);
  expect(pairs.get("t1")?.taskId).toBe("a");
});

test("matchDelegations leaves a different request, agent or a plain tool unpaired", () => {
  const runs = [run("a", 1)];
  expect(matchDelegations([call("t1", "find Predator")], runs).size).toBe(0);
  expect(matchDelegations([call("t1", "find Alien", "knowledge__other")], runs).size).toBe(0);
  expect(matchDelegations([call("t1", "find Alien", "search_docs")], runs).size).toBe(0);
  expect(matchDelegations([{ ...call("t1", "x"), args: "not an object" }], runs).size).toBe(0);
});

test("matchDelegations gives identical requests their own run, in start order", () => {
  const pairs = matchDelegations(
    [call("t1", "find Alien"), call("t2", "find Alien"), call("t3", "find Alien")],
    [run("late", 20), run("early", 10)],
  );
  expect(pairs.get("t1")?.taskId).toBe("early");
  expect(pairs.get("t2")?.taskId).toBe("late");
  expect(pairs.has("t3")).toBe(false);
});

test("liveSubagents takes the first three running runs by start time", () => {
  const runs = [4, 1, 3, 2].map((n) => run(`r${n}`, n, { running: true }));
  runs.push(run("done", 0));
  expect([...liveSubagents(runs)].toSorted()).toEqual(["r1", "r2", "r3"]);
});

test("subagentView streams a live or finished run and links a running run beyond the budget", () => {
  const live = new Set(["a"]);
  expect(subagentView(run("a", 1, { running: true }), live)).toBe("stream");
  expect(subagentView(run("b", 2, { running: true }), live)).toBe("link");
  expect(subagentView(run("c", 3), live)).toBe("stream");
});

test("matchDelegations gives the run to the retry of a call that failed, not to the failed call", () => {
  const failed: ToolActivity = {
    ...call("t1", "find Alien"),
    response: { error: "Error in tool 'knowledge__imdb': invalid mode" },
  };
  const runs = [run("started", 1)];
  const pairs = matchDelegations([failed, call("t2", "find Alien")], runs);
  expect(pairs.get("t2")?.taskId).toBe("started");
  expect(pairs.has("t1")).toBe(false);
  // A failed call still takes a run that exists when nothing else wants it (a timed-out quick run).
  expect(matchDelegations([failed], runs).get("t1")?.taskId).toBe("started");
});

const step = (name: string, pending: boolean): ToolActivity => ({ id: "t", name, pending });

test("stepState: a plain call still pending runs while its turn is active and is interrupted after", () => {
  expect(stepState(step("search_docs", true), true)).toEqual({ pending: true, interrupted: false });
  expect(stepState(step("search_docs", true), false)).toEqual({
    pending: false,
    interrupted: true,
  });
});

test("stepState: a plain call with a result is neither", () => {
  expect(stepState(step("search_docs", false), true)).toEqual({
    pending: false,
    interrupted: false,
  });
  expect(stepState(step("search_docs", false), false)).toEqual({
    pending: false,
    interrupted: false,
  });
});

test("stepState: a pending delegation keeps running while its turn or its run is running", () => {
  const delegation = step("poets__haiku", true);
  const running = run("a", 1, { running: true });
  const done = run("a", 1);
  expect(stepState(delegation, true, running)).toEqual({ pending: true, interrupted: false });
  expect(stepState(delegation, true, done)).toEqual({ pending: true, interrupted: false });
  expect(stepState(delegation, false, running)).toEqual({ pending: true, interrupted: false });
  expect(stepState(delegation, false, done)).toEqual({ pending: false, interrupted: true });
});

test("stepState: a delegation with no run follows its turn", () => {
  const delegation = step("poets__haiku", true);
  expect(stepState(delegation, true)).toEqual({ pending: true, interrupted: false });
  expect(stepState(delegation, false)).toEqual({ pending: false, interrupted: true });
});

test("buildTargetOptions carries the job label of an agent option and of a job-only option", () => {
  const options = buildTargetOptions(
    [job("worker", { displayName: "Worker" } as Partial<Job>), job("bare")],
    { worker: [{ name: "helper" }] },
  );
  expect(options.find((o) => o.agentName === "helper")).toMatchObject({ jobLabel: "Worker" });
  expect(options.find((o) => o.jobName === "bare")).toMatchObject({ jobLabel: "bare" });
});

test("buildTargetOptions labels an agent by its display name and keeps its identifiers technical", () => {
  const [option] = buildTargetOptions([job("poet")], {
    poet: [{ name: "haiku-poet", displayName: "Haiku poet" }],
  });
  expect(option).toMatchObject({
    id: targetKey({ jobName: "poet", agentName: "haiku-poet" }),
    agentName: "haiku-poet",
    label: "Haiku poet",
  });
});

test("textChatTasks hides tasks of agents with structured input", () => {
  const agentsByJob = {
    knowledge: [
      { name: "text_agent", inputSchema: { type: "string" } },
      { name: "form_agent", inputSchema: { type: "object" } },
    ],
  };
  const task = (taskId: string, agentName?: string, jobName = "knowledge"): Task => ({
    taskId,
    prompt: "hi",
    jobName,
    agentName,
  });
  const tasks = [
    task("text", "text_agent"),
    task("form", "form_agent"),
    task("no-agent"),
    task("unknown-agent", "other"),
    task("unloaded-job", "form_agent", "elsewhere"),
  ];

  expect(textChatTasks(tasks, agentsByJob).map((t) => t.taskId)).toEqual([
    "text",
    "no-agent",
    "unknown-agent",
    "unloaded-job",
  ]);
});

test("chatTargetChoices drops structured-input agents unless one is selected", () => {
  const options = buildTargetOptions([job("worker")], {
    worker: [
      { name: "text_agent", inputSchema: { type: "string" } },
      { name: "form_agent", inputSchema: { type: "object" } },
    ],
  });

  expect(chatTargetChoices(options, null).map((o) => o.agentName)).toEqual(["text_agent"]);
  const formId = options.find((o) => o.agentName === "form_agent")!.id;
  expect(chatTargetChoices(options, formId).map((o) => o.agentName)).toEqual([
    "text_agent",
    "form_agent",
  ]);
});

test("groupChatsByRecency sorts newest first and buckets by day, undated chats last", () => {
  const now = new Date(2026, 5, 15, 12).getTime();
  const at = (days: number, hours = 0) => new Date(2026, 5, 15 - days, 12 - hours).getTime();
  const chat = (taskId: string, lastUpdateTime?: number): Task => ({
    taskId,
    prompt: "p",
    lastUpdateTime,
  });
  const groups = groupChatsByRecency(
    [
      chat("old", at(30)),
      chat("undated"),
      chat("today-early", at(0, 5)),
      chat("yesterday", at(1)),
      chat("week", at(4)),
      chat("today-late", at(0, 1)),
    ],
    now,
  );

  expect(groups.map((g) => [g.label, g.tasks.map((t) => t.taskId)])).toEqual([
    ["Today", ["today-late", "today-early"]],
    ["Yesterday", ["yesterday"]],
    ["Previous 7 days", ["week"]],
    ["Earlier", ["old", "undated"]],
  ]);
  expect(groupChatsByRecency([], now)).toEqual([]);
});

test("filterChats matches title, job and agent names ignoring case, and keeps all for a blank query", () => {
  const chats: Task[] = [
    {
      taskId: "a",
      prompt: "p",
      name: "Invoice totals",
      jobName: "jobs/extract",
      agentName: "reader",
    },
    { taskId: "b", prompt: "p", name: "Holiday plan", jobName: "jobs/chat", agentName: "planner" },
  ];
  const ids = (query: string) => filterChats(chats, query).map((task) => task.taskId);
  expect(ids("  INVOICE ")).toEqual(["a"]);
  expect(ids("planner")).toEqual(["b"]);
  expect(ids("extract")).toEqual(["a"]);
  expect(ids("nothing")).toEqual([]);
  expect(ids("  ")).toEqual(["a", "b"]);
});
