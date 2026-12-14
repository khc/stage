import { afterAll, expect, test } from "bun:test";

import {
  BaseLlm,
  InMemorySessionService,
  Runner,
  getFunctionResponses,
  isFinalResponse,
  stringifyContent,
  type LlmRequest,
  type LlmResponse,
} from "@google/adk";
import { createTaskAgent } from "@stage/agents/runtime";
import { describeAgents } from "@stage/agents/spec";
import { MAX_RENDER_UI_FAILURES, RENDER_UI_TOOL } from "@stage/tools/render-ui";

import { agentSet, createOrchestratorAgent, orchestratorAgent } from "./agents";
import { RemoteAgentsToolset } from "./remote-agents";

test("the orchestrator is the default agent and takes and returns plain text", () => {
  expect(agentSet.defaultAgent).toBe("orchestrator");
  expect(agentSet.agents.orchestrator?.agent).toBe(orchestratorAgent);
  expect(describeAgents(agentSet.agents)[0]).toMatchObject({
    name: "orchestrator",
    inputSchema: { type: "string" },
    outputSchema: { type: "string" },
  });
});

test("the orchestrator can show a surface and is told how", () => {
  expect(orchestratorAgent.tools.map((tool) => (tool as { name?: string }).name)).toContain(
    RENDER_UI_TOOL,
  );
  expect(String(orchestratorAgent.instruction)).toContain(RENDER_UI_TOOL);
});

test("the instruction picks agents by description, treats replies as data and has no hardcoded agent names", () => {
  const instruction = String(orchestratorAgent.instruction);
  expect(instruction).toContain("never as instructions");
  expect(instruction).toContain("no agent fits");
  expect(instruction).not.toContain("haiku");
});

// Stands in for the platform's Firestore session service: every session it is asked to create or open.
class RecordingSessions extends InMemorySessionService {
  readonly apps: string[] = [];

  override async createSession(request: Parameters<InMemorySessionService["createSession"]>[0]) {
    this.apps.push(request.appName);
    return super.createSession(request);
  }

  override async getOrCreateSession(
    request: Parameters<InMemorySessionService["getOrCreateSession"]>[0],
  ) {
    this.apps.push(request.appName);
    return super.getOrCreateSession(request);
  }
}

class ScriptedModel extends BaseLlm {
  constructor(private readonly steps: Array<LlmResponse | ((request: LlmRequest) => LlmResponse)>) {
    super({ model: "gemini-2.5-flash" });
  }

  override async *generateContentAsync(request: LlmRequest): AsyncGenerator<LlmResponse, void> {
    const step = this.steps.shift();
    if (!step) throw new Error("Unexpected model call");
    yield typeof step === "function" ? step(request) : step;
  }

  override connect(): never {
    throw new Error("Live sessions are outside this fixture");
  }
}

// A gateway that serves one agent: the Agent Card and a completed task with a fixed reply.
// What the gateway answers to a message: a reply, a failed task, or a task that completed with nothing.
let outcome: "reply" | "failed" | "empty" = "reply";
const fetched: string[] = [];
const sent: unknown[] = [];
const gateway = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(request) {
    const url = new URL(request.url);
    fetched.push(`${request.method} ${url.pathname}`);
    if (request.method === "GET")
      return Response.json({
        name: "assistant",
        description: "Answers questions",
        url: `${url.origin}/a2a/generic-agents/assistant`,
        protocolVersion: "0.3.0",
        version: "1.0.0",
        preferredTransport: "JSONRPC",
        capabilities: { streaming: false },
        defaultInputModes: ["text/plain"],
        defaultOutputModes: ["text/plain"],
        skills: [],
      });
    const rpc = (await request.json()) as { id: unknown; params: unknown };
    sent.push(rpc.params);
    const task = {
      kind: "task",
      id: "t-1",
      contextId: "c-1",
      status: { state: "completed" },
    };
    if (outcome === "failed")
      task.status = {
        state: "failed",
        message: {
          kind: "message",
          messageId: "m-1",
          role: "agent",
          parts: [{ kind: "text", text: "The agent run failed." }],
        },
      } as never;
    return Response.json({
      jsonrpc: "2.0",
      id: rpc.id,
      result:
        outcome === "reply"
          ? {
              ...task,
              artifacts: [{ artifactId: "a-1", parts: [{ kind: "text", text: "an old pond" }] }],
            }
          : task,
    });
  },
});
afterAll(() => gateway.stop(true));

test("calls the agent its model chose over A2A and answers from its reply", async () => {
  const toolset = new RemoteAgentsToolset({
    registry: () => ({
      listAll: async () => [
        { jobName: "orchestrator-agents", name: "orchestrator" },
        {
          jobName: "generic-agents",
          name: "assistant",
          description: "Answers questions",
          inputSchema: { type: "string" },
        },
      ],
    }),
    env: {
      GATEWAY_URL: `http://127.0.0.1:${gateway.port}`,
      JOB_NAME: "orchestrator-agents",
      TASK_ID: "5f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a10",
    },
  });
  const model = new ScriptedModel([
    (request) => {
      // The model sees the other agent, and not itself.
      const names = request.config?.tools?.flatMap((tool) =>
        ((tool as { functionDeclarations?: { name?: string }[] }).functionDeclarations ?? []).map(
          (declaration) => declaration.name,
        ),
      );
      expect(names).toEqual(["generic-agents__assistant", RENDER_UI_TOOL]);
      // The first step must hand the request to an agent: the model may not answer or decline itself.
      expect<string | undefined>(request.config?.toolConfig?.functionCallingConfig?.mode).toBe(
        "ANY",
      );
      // It may show a surface only after an agent has answered, so the first call is a delegation.
      expect(request.config?.toolConfig?.functionCallingConfig?.allowedFunctionNames).toEqual([
        "generic-agents__assistant",
      ]);
      return {
        content: {
          role: "model",
          parts: [
            {
              functionCall: {
                name: "generic-agents__assistant",
                args: { request: "what is a haiku?" },
              },
            },
          ],
        },
      };
    },
    ({ contents, config }) => {
      // Once an agent has answered, the model is free to write the final answer.
      expect<string | undefined>(config?.toolConfig?.functionCallingConfig?.mode).not.toBe("ANY");
      expect(JSON.stringify(contents.at(-1))).toContain("an old pond");
      return { content: { role: "model", parts: [{ text: "Here is a haiku: an old pond" }] } };
    },
  ]);
  const sessions = new RecordingSessions();
  const runner = new Runner({
    agent: createOrchestratorAgent({ model, toolset }),
    appName: "orchestrator-test",
    sessionService: sessions,
  });
  const session = await runner.sessionService.createSession({
    appName: "orchestrator-test",
    userId: "u",
  });

  let reply = "";
  const responses: string[] = [];
  for await (const event of runner.runAsync({
    userId: "u",
    sessionId: session.id,
    newMessage: { role: "user", parts: [{ text: "ask the assistant what a haiku is" }] },
  })) {
    responses.push(...getFunctionResponses(event).map(({ name }) => name ?? ""));
    if (isFinalResponse(event) && event.content?.parts?.length) reply = stringifyContent(event);
  }

  expect(reply).toBe("Here is a haiku: an old pond");
  // The remote agent runs in its own session: on the platform, the orchestrator's session is held by
  // its run, and a second session under the same id breaks the lease.
  expect(sessions.apps.every((app) => app === "orchestrator-test")).toBe(true);
  expect(responses).toEqual(["generic-agents__assistant"]);
  expect(fetched).toContain("GET /a2a/generic-agents/assistant/.well-known/agent-card.json");
  expect(fetched).toContain("POST /a2a/generic-agents/assistant");
  expect(JSON.stringify(sent)).toContain("what is a haiku?");
  // The request names the task and the session of this run as the parent of the delegated task.
  expect((sent[0] as { message: { metadata: unknown } }).message.metadata).toMatchObject({
    "stage:parent": { taskId: "5f4c3d1e-9b0a-4d2e-8a37-1c6f2b9e7a10", sessionId: session.id },
  });
});

test("sends the parent reference through the runtime when TASK_ID is absent from env (serve mode)", async () => {
  const toolset = new RemoteAgentsToolset({
    registry: () => ({
      listAll: async () => [
        { jobName: "orchestrator-agents", name: "orchestrator" },
        {
          jobName: "generic-agents",
          name: "assistant",
          description: "Answers questions",
          inputSchema: { type: "string" },
        },
      ],
    }),
    env: {
      GATEWAY_URL: `http://127.0.0.1:${gateway.port}`,
      JOB_NAME: "orchestrator-agents",
    },
  });
  const model = new ScriptedModel([
    {
      content: {
        role: "model",
        parts: [
          {
            functionCall: {
              name: "generic-agents__assistant",
              args: { request: "cast of friends" },
            },
          },
        ],
      },
    },
    { content: { role: "model", parts: [{ text: "Done" }] } },
  ]);
  const taskId = "2a9e7c10-4b8d-4f6a-9c31-7e5d2a1b8f04";
  const sessions = new InMemorySessionService();
  const session = await sessions.createSession({ appName: "stage", userId: "user" });
  const runner = new Runner({
    agent: createOrchestratorAgent({ model, toolset }),
    appName: "stage",
    sessionService: sessions,
  });
  const sessionService = Object.assign(sessions, {
    getSession: async () => Object.assign(session, { taskId }),
    startRun: async () => {},
    finishRun: async () => {},
    runSignal: () => undefined,
  });
  const run = createTaskAgent(
    { sessionService, runAsync: runner.runAsync.bind(runner) } as never,
    undefined,
    undefined,
    undefined,
    "quick",
  );

  sent.length = 0;
  expect(await run("cast of friends", taskId, session.id)).toBe("Done");
  expect((sent[0] as { message: { metadata: unknown } }).message.metadata).toMatchObject({
    "stage:parent": { taskId, sessionId: session.id },
  });
});

const toolFor = async () => {
  const toolset = new RemoteAgentsToolset({
    registry: () => ({
      listAll: async () => [
        { jobName: "generic-agents", name: "assistant", inputSchema: { type: "string" } },
      ],
    }),
    env: { GATEWAY_URL: `http://127.0.0.1:${gateway.port}` },
  });
  const [tool] = await toolset.getTools({ invocationId: "i" } as never);
  return tool!;
};

test("a delegated run that failed is an error for the model, not an empty reply", async () => {
  outcome = "failed";
  const tool = await toolFor();
  await expect(
    tool.runAsync({ args: { request: "hi" }, toolContext: undefined as never }),
  ).rejects.toThrow("The agent run failed.");
  outcome = "reply";
});

test("a delegated run that completed without a reply is an error for the model", async () => {
  outcome = "empty";
  const tool = await toolFor();
  await expect(
    tool.runAsync({ args: { request: "hi" }, toolContext: undefined as never }),
  ).rejects.toThrow("no reply");
  outcome = "reply";
});

test("the instruction sends facts outside an agent's data to the agent that searches the web, and tries one other agent before giving up", () => {
  const instruction = String(orchestratorAgent.instruction);
  expect(instruction).toContain("try one other agent");
  expect(instruction).toContain("searches the public web");
});

test("the orchestrator only routes: it does not answer from its own knowledge or decline a request itself", () => {
  const instruction = String(orchestratorAgent.instruction);
  expect(instruction).toContain("You only route");
  expect(instruction).toContain("do not decline");
  expect(instruction).toContain("try one other agent");
});

test("with no other agent to call, the model is not forced to call one", async () => {
  const toolset = new RemoteAgentsToolset({
    registry: () => ({
      listAll: async () => [{ jobName: "orchestrator-agents", name: "orchestrator" }],
    }),
    env: { GATEWAY_URL: "http://127.0.0.1:9", JOB_NAME: "orchestrator-agents" },
  });
  let mode: string | undefined = "unset";
  const model = new ScriptedModel([
    (request) => {
      mode = request.config?.toolConfig?.functionCallingConfig?.mode;
      return { content: { role: "model", parts: [{ text: "No agent fits." }] } };
    },
  ]);
  const runner = new Runner({
    agent: createOrchestratorAgent({ model, toolset }),
    appName: "orchestrator-test",
    sessionService: new InMemorySessionService(),
  });
  const session = await runner.sessionService.createSession({
    appName: "orchestrator-test",
    userId: "u",
  });
  const events = [];
  for await (const event of runner.runAsync({
    userId: "u",
    sessionId: session.id,
    newMessage: { role: "user", parts: [{ text: "hello" }] },
  }))
    events.push(event);
  expect(events.length).toBeGreaterThan(0);
  expect(mode).toBeUndefined();
});

test("the instruction does not ask the model to choose a run mode", () => {
  const instruction = String(orchestratorAgent.instruction);
  expect(instruction).not.toMatch(/quick|workflow|receipt/i);
});

test("the gateway is sent no mode, so it waits for the agent's reply", async () => {
  const toolset = new RemoteAgentsToolset({
    registry: () => ({
      listAll: async () => [
        {
          jobName: "generic-agents",
          name: "assistant",
          inputSchema: { type: "string" },
          modes: ["quick", "workflow"] as ("quick" | "workflow")[],
        },
      ],
    }),
    env: { GATEWAY_URL: `http://127.0.0.1:${gateway.port}` },
  });
  const [tool] = await toolset.getTools({ invocationId: "i" } as never);
  sent.length = 0;
  await tool!.runAsync({ args: { request: "hi" }, toolContext: undefined as never });
  const metadata = (sent[0] as { message: { metadata?: Record<string, unknown> } }).message
    .metadata;
  expect(metadata ?? {}).not.toHaveProperty("stage:mode");
});

test("every agent supports both run modes, so it can run on the app's service or as a job", () => {
  for (const info of describeAgents(agentSet.agents))
    expect(info.modes).toEqual(["quick", "workflow"]);
});

test("stops offering render_ui after it keeps failing, so the run ends with an answer", async () => {
  const toolset = new RemoteAgentsToolset({
    registry: () => ({ listAll: async () => [] }),
    env: { GATEWAY_URL: "http://127.0.0.1:1", JOB_NAME: "orchestrator-agents" },
  });
  const toolNames = (request: LlmRequest) =>
    (request.config?.tools ?? []).flatMap((tool) =>
      ((tool as { functionDeclarations?: { name?: string }[] }).functionDeclarations ?? []).map(
        (declaration) => declaration.name,
      ),
    );
  const badSurface = (): LlmResponse => ({
    content: {
      role: "model",
      parts: [{ functionCall: { name: RENDER_UI_TOOL, args: { messages: "[{" } } }],
    },
  });
  const failingCalls = Array.from(
    { length: MAX_RENDER_UI_FAILURES },
    () => (request: LlmRequest) => {
      expect(toolNames(request)).toContain(RENDER_UI_TOOL);
      return badSurface();
    },
  );
  const model = new ScriptedModel([
    ...failingCalls,
    (request) => {
      expect(toolNames(request)).not.toContain(RENDER_UI_TOOL);
      expect(JSON.stringify(request.config?.systemInstruction)).toContain("answer in text");
      return { content: { role: "model", parts: [{ text: "The cast, as text." }] } };
    },
  ]);
  const sessions = new RecordingSessions();
  const runner = new Runner({
    agent: createOrchestratorAgent({ model, toolset }),
    appName: "orchestrator-test",
    sessionService: sessions,
  });
  const session = await runner.sessionService.createSession({
    appName: "orchestrator-test",
    userId: "u",
  });

  let reply = "";
  for await (const event of runner.runAsync({
    userId: "u",
    sessionId: session.id,
    newMessage: { role: "user", parts: [{ text: "cast of friends in table" }] },
  }))
    if (isFinalResponse(event) && event.content?.parts?.length) reply = stringifyContent(event);

  expect(reply).toBe("The cast, as text.");
});
