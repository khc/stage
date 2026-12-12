import { afterEach, beforeEach, expect, test } from "bun:test";

import {
  BaseLlm,
  InMemoryRunner,
  isFinalResponse,
  stringifyContent,
  type LlmRequest,
  type LlmResponse,
} from "@google/adk";

import { createHomeAssistant } from "./home-assistant";

class ScriptedModel extends BaseLlm {
  constructor(private readonly steps: LlmResponse[]) {
    super({ model: "gemini-2.5-flash" });
  }

  override async *generateContentAsync(_request: LlmRequest): AsyncGenerator<LlmResponse, void> {
    const step = this.steps.shift();
    if (!step) throw new Error("Unexpected model call");
    yield step;
  }

  override connect(): never {
    throw new Error("Live sessions are outside this fixture");
  }
}

const call = (name: string, args: Record<string, unknown> = {}): LlmResponse => ({
  content: { role: "model", parts: [{ functionCall: { name, args } }] },
});
const say = (text: string): LlmResponse => ({ content: { role: "model", parts: [{ text }] } });

const env = {
  DOMU_GRAPHQL_URL: "http://domu.test/api/graphql",
  DOMU_GRAPHQL_API_KEY: " k1 ",
  EXA_API_KEY: "e1",
};

// The tools bind `fetch` when the agent is created, so the stub is installed before each test builds one.
const realFetch = globalThis.fetch;
const requests: Request[] = [];
beforeEach(() => {
  requests.length = 0;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    requests.push(new Request(url, init));
    return url.startsWith("https://api.exa.ai")
      ? Response.json({ results: [{ url: "https://example.com/curve", title: "Curve" }] })
      : Response.json({ data: { locations: [{ name: "Home" }] } });
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

// Runs one message; returns the final reply and what the tools answered, in order.
const run = async (steps: LlmResponse[], agentEnv: Record<string, string | undefined> = env) => {
  const agent = createHomeAssistant({ model: new ScriptedModel(steps), env: agentEnv });
  const runner = new InMemoryRunner({ agent, appName: "domu-test" });
  const session = await runner.sessionService.createSession({
    appName: "domu-test",
    userId: "test-user",
  });
  let reply = "";
  const toolResults: unknown[] = [];
  for await (const event of runner.runAsync({
    userId: "test-user",
    sessionId: session.id,
    newMessage: { role: "user", parts: [{ text: "Hi" }] },
  })) {
    for (const part of event.content?.parts ?? [])
      if (part.functionResponse) toolResults.push(part.functionResponse.response);
    if (isFinalResponse(event) && event.content?.parts?.length) reply = stringifyContent(event);
  }
  return { reply, toolResults };
};

test("the agent has the GraphQL and web search tools and answers in free text", () => {
  const agent = createHomeAssistant({ model: new ScriptedModel([]), env });

  expect(agent.name).toBe("home-assistant");
  expect(agent.tools.map((tool) => (tool as { name: string }).name)).toEqual([
    "graphql_schema",
    "graphql_query",
    "search_web",
  ]);
  expect(agent.outputSchema).toBeUndefined();
});

test("the schema tool describes the endpoint's schema from one introspection call", async () => {
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    requests.push(new Request(url, init));
    return Response.json({
      data: {
        __schema: {
          queryType: { name: "Query" },
          types: [
            {
              kind: "OBJECT",
              name: "Query",
              fields: [{ name: "home", args: [], type: { kind: "SCALAR", name: "String" } }],
            },
          ],
        },
      },
    });
  }) as unknown as typeof fetch;

  const { toolResults } = await run([call("graphql_schema"), say("ok")]);

  expect(toolResults).toEqual([{ schema: "type Query {\n  home: String\n}" }]);
  expect(requests).toHaveLength(1);
});

test("a home question is a read-only query to domu with the key as a bearer token", async () => {
  const { reply, toolResults } = await run([
    call("graphql_query", { query: "{ locations { name } }" }),
    say("Your home is called Home."),
  ]);

  expect(reply).toBe("Your home is called Home.");
  expect(toolResults).toEqual([{ data: { locations: [{ name: "Home" }] } }]);
  expect(requests).toHaveLength(1);
  expect(requests[0]?.url).toBe(env.DOMU_GRAPHQL_URL);
  expect(requests[0]?.method).toBe("POST");
  expect(requests[0]?.headers.get("authorization")).toBe("Bearer k1");
});

test("a mutation is rejected and never sent", async () => {
  const { toolResults } = await run([
    call("graphql_query", { query: "mutation { setHeatingCurve(value: 1) { ok } }" }),
    say("I cannot change settings."),
  ]);

  expect(toolResults).toEqual([{ error: "graphql_query_only" }]);
  expect(requests).toHaveLength(0);
});

test("a web search sends the model's query to Exa with the key", async () => {
  const { toolResults } = await run([
    call("search_web", { query: "what is a heating curve" }),
    say("A heating curve sets the flow temperature."),
  ]);

  expect(toolResults).toEqual([
    {
      results: [{ title: "Curve", url: "https://example.com/curve", highlights: [] }],
    },
  ]);
  expect(requests[0]?.url).toBe("https://api.exa.ai/search");
  expect(requests[0]?.headers.get("x-api-key")).toBe("e1");
  expect(await requests[0]?.json()).toMatchObject({ query: "what is a heating curve" });
});

test("a web search without a key is not configured and sends nothing", async () => {
  const { EXA_API_KEY: _key, ...withoutKey } = env;
  const { toolResults } = await run(
    [call("search_web", { query: "what is a heating curve" }), say("Search is unavailable.")],
    withoutKey,
  );

  expect(toolResults).toEqual([{ error: "web_search_not_configured" }]);
  expect(requests).toHaveLength(0);
});

test("the instruction sends the agent to the schema and names no field of the domu schema", () => {
  const { instruction } = createHomeAssistant({ model: new ScriptedModel([]), env });
  expect(instruction).toContain("graphql_schema");
  expect(instruction).not.toMatch(/vaillantSystem|netatmo\.history|attribute\(key/);
});
