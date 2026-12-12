import { expect, test } from "bun:test";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterContextProvider, createMemoryHistory, createRouter } from "@tanstack/react-router";
import { renderToStaticMarkup } from "react-dom/server";

import { router as appRouter } from "@/router";

import { AssistantComposer } from "./assistant-composer";
import type { AssistantTargetOption, ChatTurn, SubagentRun } from "./assistant-model";
import { AssistantThread } from "./assistant-thread";

test("AssistantThread welcome state shows the animated Stage logo above the helper text", () => {
  const html = renderToStaticMarkup(
    <AssistantThread
      turns={[]}
      target={{ jobName: "orchestrator", agentName: "orchestrator" }}
      onStarterSelect={() => {}}
    />,
  );

  expect(html).not.toContain("How can I help today?");
  expect(html).toMatch(
    /<svg[^>]*class="stage-lava\b[^>]*>.*?<\/svg>.*?data-slot="empty-description"[^>]*>Start a conversation/,
  );
  expect(html).toContain('image.svg#wordmark"');
  expect(html).not.toContain('image.svg#tagline"'); // the descriptor is off by default
  expect(html).toContain('image.svg#left-ribbons"');
  expect(html).toContain('image.svg#right-ribbons"');
  expect(html).toContain(">orchestrator</span> by default");
  expect(html).not.toContain("orchestrator (orchestrator)");
  expect(html).toContain("Summarize what agents and tools are available");
});

test("AssistantThread shows the working line, not the logo, while a run has not produced events yet", () => {
  const html = renderToStaticMarkup(
    <AssistantThread turns={[]} isRunning onStarterSelect={() => {}} />,
  );

  expect(html).toContain("Working on it");
  expect(html).not.toContain('class="stage-lava ');
  expect(html).not.toContain("Start a conversation");
});

test("AssistantThread shows why a run failed even when it wrote no events", () => {
  const html = renderToStaticMarkup(
    <AssistantThread
      turns={[]}
      runError="agent service failed: HTTP 503"
      onStarterSelect={() => {}}
    />,
  );

  expect(html).toContain("Run failed");
  expect(html).toContain("agent service failed: HTTP 503");
  expect(html).not.toContain("Start a conversation");
});

test("AssistantThread shows a failed run once when the last turn already carries the error", () => {
  const turns: ChatTurn[] = [
    { id: "u1", kind: "user", text: "temperature?" },
    {
      id: "a1",
      kind: "assistant",
      author: "orchestrator",
      thoughts: [],
      tools: [],
      textSegments: [],
      a2ui: [],
      errorMessage: "Inception Labs (mercury-3) request failed (400): refused",
    },
  ];
  const html = renderToStaticMarkup(
    <AssistantThread
      turns={turns}
      runError="Agent returned no final response"
      onStarterSelect={() => {}}
    />,
  );

  expect(html).toContain("request failed (400): refused");
  expect(html).not.toContain("Run failed");
  expect(html).not.toContain("Agent returned no final response");
});

test("AssistantThread renders user and Markdown assistant turns without raw technical dumps", () => {
  const turns: ChatTurn[] = [
    { id: "u1", kind: "user", text: "What did we find?" },
    {
      id: "a1",
      kind: "assistant",
      author: "orchestrator",
      thoughts: ["Reviewing extracted documents."],
      tools: [
        {
          id: "t1",
          name: "search_docs",
          args: { q: "summary" },
          response: { ok: true },
          pending: false,
        },
      ],
      textSegments: ["Here is the **key result**:\n\n- Item A"],
      a2ui: [],
    },
  ];

  const html = renderToStaticMarkup(<AssistantThread turns={turns} onStarterSelect={() => {}} />);

  expect(html).toContain("What did we find?");
  expect(html).toContain("<strong>key result</strong>");
  expect(html).toContain("<li>Item A</li>");
  expect(html).toContain("Thought");
  expect(html).toContain("Called search_docs");
  expect(html).not.toContain("Raw event");
  expect(html).not.toContain("Session state");
  expect(html).not.toContain('class="stage-lava ');
});

test("AssistantComposer renders target selector, attachment button, and disables send without text", () => {
  const options: AssistantTargetOption[] = [
    {
      id: '["orchestrator","orchestrator"]',
      jobName: "orchestrator",
      agentName: "orchestrator",
      label: "orchestrator · orchestrator",
      jobLabel: "orchestrator",
      isOrchestrator: true,
    },
  ];

  const emptyHtml = renderToStaticMarkup(
    <AssistantComposer
      value="   "
      onChange={() => {}}
      onSubmit={() => {}}
      target={{ jobName: "orchestrator", agentName: "orchestrator" }}
      targetOptions={options}
      stagedFiles={[new File(["hi"], "notes.txt")]}
      onTargetChange={() => {}}
      modelOptions={[]}
      onModelChange={() => {}}
      onAttachFiles={() => {}}
    />,
  );

  expect(emptyHtml).toContain("notes.txt");
  expect(emptyHtml).toContain("orchestrator · orchestrator");
  expect(emptyHtml).toContain('aria-label="Attach file"');
  expect(emptyHtml).toContain('aria-label="Send message"');
  expect(emptyHtml).toMatch(
    /disabled=""[^>]*aria-label="Send message"|aria-label="Send message"[^>]*disabled=""/,
  );
});

test("AssistantComposer shows the model picker with the chosen model, and hides it without models", () => {
  const base = {
    value: "hi",
    onChange: () => {},
    onSubmit: () => {},
    target: { jobName: "orchestrator" },
    targetOptions: [],
    onTargetChange: () => {},
    onAttachFiles: () => {},
  };
  const modelOptions = [
    { ref: { providerId: "p", model: "flash" }, label: "Express · flash", provider: "Express" },
    { ref: { providerId: "p", model: "pro" }, label: "Express · pro", provider: "Express" },
  ];
  const withModels = renderToStaticMarkup(
    <AssistantComposer
      {...base}
      modelOptions={modelOptions}
      model={modelOptions[1]!.ref}
      onModelChange={() => {}}
    />,
  );
  expect(withModels).toContain('aria-label="Model"');
  expect(withModels).toContain("Express · pro");

  const without = renderToStaticMarkup(
    <AssistantComposer {...base} modelOptions={[]} onModelChange={() => {}} />,
  );
  expect(without).not.toContain('aria-label="Model"');
});

test("AssistantComposer shows the reasoning effort picker only for a model that takes one", () => {
  const base = {
    value: "hi",
    onChange: () => {},
    onSubmit: () => {},
    target: { jobName: "orchestrator" },
    targetOptions: [],
    onTargetChange: () => {},
    onAttachFiles: () => {},
    onModelChange: () => {},
    onEffortChange: () => {},
  };
  const modelOptions = [
    { ref: { providerId: "p", model: "flash" }, label: "Express · flash", provider: "Express" },
    {
      ref: { providerId: "o", model: "gpt-6-luna" },
      label: "OpenAI · gpt-6-luna",
      provider: "OpenAI",
      supportsEffort: true as const,
    },
  ];
  const picker = 'aria-label="Reasoning effort"';
  const openai = renderToStaticMarkup(
    <AssistantComposer
      {...base}
      modelOptions={modelOptions}
      model={modelOptions[1]!.ref}
      effort="high"
    />,
  );
  expect(openai).toContain(picker);
  expect(openai).toContain("High");
  const google = renderToStaticMarkup(
    <AssistantComposer {...base} modelOptions={modelOptions} model={modelOptions[0]!.ref} />,
  );
  expect(google).not.toContain(picker);
  const jobDefault = renderToStaticMarkup(
    <AssistantComposer {...base} modelOptions={modelOptions} />,
  );
  expect(jobDefault).not.toContain(picker);
});

test("AssistantComposer shows the agent and model pickers as the same pill, and locks the agent", () => {
  const base = {
    value: "hi",
    onChange: () => {},
    onSubmit: () => {},
    target: { jobName: "orchestrator", agentName: "orchestrator" },
    targetOptions: [
      { id: '["orchestrator","orchestrator"]', label: "orchestrator · orchestrator" },
      { id: '["poet"]', label: "poet" },
    ] as AssistantTargetOption[],
    onTargetChange: () => {},
    modelOptions: [
      { ref: { providerId: "p", model: "flash" }, label: "Express · flash", provider: "Express" },
    ],
    onModelChange: () => {},
    onAttachFiles: () => {},
  };
  const html = renderToStaticMarkup(<AssistantComposer {...base} />);
  const trigger = (label: string) =>
    html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? "";
  expect(trigger("Assistant agent")).toContain('data-slot="select-trigger"');
  expect(trigger("Model")).toContain('data-slot="select-trigger"');
  expect(trigger("Assistant agent")).toContain("rounded-full");
  expect(html).toContain("orchestrator · orchestrator");

  const locked = renderToStaticMarkup(<AssistantComposer {...base} targetLocked />);
  expect(locked.match(/<button[^>]*aria-label="Assistant agent"[^>]*>/)?.[0]).toMatch(
    /disabled=""|data-disabled/,
  );
});

test("AssistantComposer renders the Job/Service toggle and disables Service when unavailable", () => {
  const base = {
    value: "hi",
    onChange: () => {},
    onSubmit: () => {},
    target: { jobName: "orchestrator", agentName: "orchestrator" },
    targetOptions: [],
    onTargetChange: () => {},
    modelOptions: [],
    onModelChange: () => {},
    onAttachFiles: () => {},
  };

  const tabTag = (html: string, titleSubstring: string) =>
    html.match(new RegExp(`<button[^>]*title="[^"]*${titleSubstring}[^"]*"[^>]*>`))?.[0] ?? "";

  const unavailableHtml = renderToStaticMarkup(
    <AssistantComposer {...base} runMode="quick" serviceAvailable={false} />,
  );
  expect(unavailableHtml).toContain('aria-label="Execution mode"');
  expect(unavailableHtml).toContain("Job");
  expect(unavailableHtml).toContain("Service");
  expect(unavailableHtml).toContain("No Cloud Run service configured for this job");
  const disabledServiceTab = tabTag(unavailableHtml, "No Cloud Run service");
  expect(disabledServiceTab).toMatch(/disabled=""|data-disabled/);
  // Falls back to Job when service is unavailable.
  const jobTabWhenUnavailable = tabTag(unavailableHtml, "Cloud Run job");
  expect(jobTabWhenUnavailable).toContain('aria-selected="true"');

  const availableHtml = renderToStaticMarkup(
    <AssistantComposer {...base} runMode="quick" serviceAvailable />,
  );
  const enabledServiceTab = tabTag(availableHtml, "Cloud Run service");
  expect(enabledServiceTab).toContain('aria-selected="true"');
  expect(enabledServiceTab).not.toMatch(/disabled=""|data-disabled/);
});

test("AssistantThread shows the loading state where a surface will render", () => {
  const turns: ChatTurn[] = [
    {
      id: "a1",
      kind: "assistant",
      author: "assistant",
      thoughts: [],
      tools: [],
      textSegments: ["Fill this in"],
      a2ui: [{ version: "1.0", createSurface: { surfaceId: "s1" } }],
    },
  ];
  const html = renderToStaticMarkup(<AssistantThread turns={turns} onStarterSelect={() => {}} />);
  expect(html).toContain("Fill this in");
  expect(html).toContain("Loading interface…");
});

const delegationTurn = (id: string, request: string, pending = true): ChatTurn => ({
  id,
  kind: "assistant",
  author: "orchestrator",
  thoughts: [],
  tools: [{ id: `${id}-call`, name: "knowledge__imdb", args: { request }, pending }],
  textSegments: [],
  a2ui: [],
});
const subagentRun = (taskId: string, startedAt: number, request: string): SubagentRun => ({
  taskId,
  sessionId: `s-${taskId}`,
  jobName: "knowledge",
  agentName: "imdb",
  prompt: request,
  startedAt,
  running: true,
});

const renderThread = async (turns: ChatTurn[], subagents: SubagentRun[]) => {
  const router = createRouter({
    routeTree: appRouter.routeTree,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await router.load();
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <RouterContextProvider router={router}>
        <AssistantThread turns={turns} subagents={subagents} onStarterSelect={() => {}} />
      </RouterContextProvider>
    </QueryClientProvider>,
  );
};

test("AssistantThread opens a running delegation to the work of its paired run", async () => {
  const html = await renderThread(
    [delegationTurn("a1", "find Alien")],
    [subagentRun("child", 1, "find Alien")],
  );
  expect(html).toContain("Delegating to");
  expect(html).toContain("Work");
});

test("AssistantThread shows a delegation without a paired run, in a turn that ended, as not finished", async () => {
  const html = await renderThread(
    [delegationTurn("a1", "find Alien")],
    [subagentRun("child", 1, "find Predator")],
  );
  expect(html).toContain("Delegation to imdb did not finish");
  expect(html).not.toContain("Work");
});

test("AssistantThread gives the same request in two turns its own run, and links runs beyond the budget", async () => {
  const busy = [1, 2, 3].map((n) => subagentRun(`busy${n}`, n, "something else"));
  const html = await renderThread(
    [delegationTurn("a1", "find Alien"), delegationTurn("a2", "find Alien")],
    [...busy, subagentRun("second", 20, "find Alien"), subagentRun("first", 10, "find Alien")],
  );
  const hrefs = [...html.matchAll(/href="\/tasks\/([^"]+)"/g)].map((m) => m[1]);
  expect(hrefs).toEqual(["first", "second"]);
  expect(html).toContain("Follow in Tasks");
});

test("AssistantThread shows the work of a finished delegation without a click", async () => {
  const html = await renderThread(
    [delegationTurn("a1", "find Alien", false)],
    [{ ...subagentRun("child", 1, "find Alien"), running: false }],
  );
  expect(html).toContain("Delegated to");
  expect(html).toContain("Work");
});

test("AssistantThread keeps showing the turns while the conversation is still loading, so a message just sent does not vanish", () => {
  const turns: ChatTurn[] = [{ id: "pending-message", kind: "user", text: "just sent" }];
  const html = renderToStaticMarkup(
    <AssistantThread turns={turns} isLoadingSession onStarterSelect={() => {}} />,
  );
  expect(html).toContain("just sent");
  expect(html).not.toContain("Loading conversation");

  const empty = renderToStaticMarkup(
    <AssistantThread turns={[]} isLoadingSession onStarterSelect={() => {}} />,
  );
  expect(empty).toContain("Loading conversation");
});
