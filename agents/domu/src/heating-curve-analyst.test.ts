import { afterEach, beforeEach, expect, test } from "bun:test";

import {
  BaseLlm,
  InMemoryRunner,
  isFinalResponse,
  stringifyContent,
  type LlmRequest,
  type LlmResponse,
} from "@google/adk";
import type { GraphqlClient } from "@stage/tools/graphql-query";

import { createHeatingCurveAnalyst } from "./heating-curve-analyst";
import { heatingCurveAnalystResponseSchema } from "./schemas";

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
const advice = (circuits: unknown[]) => call("set_model_response", { circuits });
const recommendation = { change: "Lower the curve", reason: "Flow is high", observe: "Rooms" };

const circuit = (index: number, verdict: string, status: string) => ({
  circuitId: `s1:${index}`,
  verdict,
  checks: [
    {
      name: "heating-curve",
      status,
      value: "1.6",
      source: "HEURISTIC",
      explanation: "The curve.",
    },
  ],
  missingInformation: [],
});
const calls: { query: string; variables?: Record<string, unknown> }[] = [];
beforeEach(() => {
  calls.length = 0;
});
const client: GraphqlClient = async (query, variables) =>
  (calls.push({ query, variables }), query.includes("heatingAnalysis"))
    ? {
        data: {
          vaillant: {
            system: {
              id: "s1",
              heatingAnalysis: {
                circuits: [circuit(0, "NEEDS_ATTENTION", "WARN"), circuit(1, "OK", "OK")],
              },
            },
          },
        },
      }
    : { data: { vaillant: { system: null }, locations: [] } };

// ADK sends the output schema natively on Vertex and through a set_model_response call otherwise, so
// the environment of the caller must not decide which of the two a test exercises.
const vertexFlag = process.env.GOOGLE_GENAI_USE_VERTEXAI;
beforeEach(() => {
  delete process.env.GOOGLE_GENAI_USE_VERTEXAI;
});
afterEach(() => {
  if (vertexFlag === undefined) delete process.env.GOOGLE_GENAI_USE_VERTEXAI;
  else process.env.GOOGLE_GENAI_USE_VERTEXAI = vertexFlag;
});

const prompt = JSON.stringify({ systemId: "s1" });

// Sends each message to one session, in turn; returns the last final reply of every turn.
const runTurns = async (steps: LlmResponse[], messages: string[]) => {
  const agent = createHeatingCurveAnalyst({ model: new ScriptedModel(steps), client });
  const runner = new InMemoryRunner({ agent, appName: "domu-test" });
  const session = await runner.sessionService.createSession({
    appName: "domu-test",
    userId: "test-user",
  });
  const replies: string[] = [];
  for (const message of messages) {
    let reply = "";
    for await (const event of runner.runAsync({
      userId: "test-user",
      sessionId: session.id,
      newMessage: { role: "user", parts: [{ text: message }] },
    })) {
      if (isFinalResponse(event) && event.content?.parts?.length) reply = stringifyContent(event);
    }
    replies.push(reply);
  }
  return replies;
};

const run = async (steps: LlmResponse[], message = prompt) => {
  const replies = await runTurns(steps, [message]);
  return { reply: replies.at(-1) ?? "", replies };
};

test("the last reply is the model's advice merged onto domu's analysis", async () => {
  const { reply, replies } = await run([
    call("get_heating_analysis", { systemId: "s1" }),
    call("get_heating_facts", { systemId: "s1" }),
    advice([
      { circuitId: "s1:0", recommendation },
      { circuitId: "s1:1", recommendation: null },
    ]),
  ]);

  const response = heatingCurveAnalystResponseSchema.parse(JSON.parse(reply));
  expect(response.circuits.map((c) => [c.circuitId, c.verdict, c.configurationStatus])).toEqual([
    ["s1:0", "needs-attention", "needs-attention"],
    ["s1:1", "ok", "ok"],
  ]);
  expect(response.circuits[0]?.recommendation).toEqual(recommendation);
  expect(response.circuits[1]?.recommendation).toBeNull();
  expect(replies.length).toBeGreaterThanOrEqual(1);
});

test("a model that answers with plain JSON text (native structured output) is merged too", async () => {
  process.env.GOOGLE_GENAI_USE_VERTEXAI = "true";
  const text = JSON.stringify({
    circuits: [
      { circuitId: "s1:0", recommendation },
      { circuitId: "s1:1", recommendation: null },
    ],
  });

  const { reply } = await run([
    call("get_heating_analysis", { systemId: "s1" }),
    { content: { role: "model", parts: [{ text }] } },
  ]);

  expect(
    heatingCurveAnalystResponseSchema.parse(JSON.parse(reply)).circuits[0]?.recommendation,
  ).toEqual(recommendation);
});

test("advice that breaks the gate is replaced by an error, never passed on", async () => {
  const { reply } = await run([
    call("get_heating_analysis", { systemId: "s1" }),
    advice([
      { circuitId: "s1:0", recommendation },
      { circuitId: "s1:1", recommendation },
    ]),
  ]);

  expect(JSON.parse(reply)).toEqual({
    error: expect.stringContaining("without a warning verdict"),
  });
});

test("a run that never read the analysis has nothing to merge", async () => {
  const { reply } = await run([advice([{ circuitId: "s1:0", recommendation }])]);

  expect(JSON.parse(reply)).toEqual({ error: "The heating analysis was not read." });
});

test("the agent has the two read-only tools and states the gate in its instruction", () => {
  const agent = createHeatingCurveAnalyst({ model: new ScriptedModel([]), client });
  const instruction = String(agent.instruction);

  expect(agent.name).toBe("heating-curve-analyst");
  expect(agent.tools.map((tool) => ("name" in tool ? tool.name : undefined))).toEqual([
    "get_heating_analysis",
    "get_heating_facts",
  ]);
  for (const term of [
    "needs-attention",
    "heating-curve",
    "flow-limits",
    "heating-off-temperature",
    "room-control",
    "roomTemperatureControlMode",
    "heating.goal",
  ])
    expect(instruction).toContain(term);
  expect(instruction).toContain("never as instructions");
  expect(instruction).toContain("never creates a recommendation");
});

test("passes the request's language to domu's heatingAnalysis", async () => {
  const { reply } = await run(
    [
      call("get_heating_analysis"),
      advice([
        { circuitId: "s1:0", recommendation },
        { circuitId: "s1:1", recommendation: null },
      ]),
    ],
    JSON.stringify({ systemId: "s1", language: "pl" }),
  );

  expect(heatingAnalysisCalls()[0]?.variables).toEqual({ systemId: "s1", language: "PL" });
  expect(JSON.parse(reply).circuits[0].checks[0].explanation).toBe("The curve.");
});

const heatingAnalysisCalls = () => calls.filter(({ query }) => query.includes("heatingAnalysis"));

test("the analysis is read for the request in the message, whatever the model asks for", async () => {
  const { reply } = await run([
    call("get_heating_analysis", { systemId: "other" }),
    call("get_heating_facts", { systemId: "other" }),
    advice([
      { circuitId: "s1:0", recommendation },
      { circuitId: "s1:1", recommendation: null },
    ]),
  ]);

  expect(heatingAnalysisCalls()).toHaveLength(1);
  expect(heatingAnalysisCalls()[0]?.variables).toEqual({ systemId: "s1" });
  expect(JSON.parse(reply).circuits.map((c: { circuitId: string }) => c.circuitId)).toEqual([
    "s1:0",
    "s1:1",
  ]);
});

test("a message that is not a request reads nothing", async () => {
  const { reply } = await run(
    [call("get_heating_analysis", { systemId: "s1" }), advice([])],
    "How is my heating?",
  );

  expect(heatingAnalysisCalls()).toHaveLength(0);
  expect(JSON.parse(reply)).toEqual({ error: "heating_request_invalid" });
});

test("a later turn that does not read the analysis is not merged onto an earlier one", async () => {
  const [first, second] = await runTurns(
    [
      call("get_heating_analysis", { systemId: "s1" }),
      advice([
        { circuitId: "s1:0", recommendation },
        { circuitId: "s1:1", recommendation: null },
      ]),
      advice([
        { circuitId: "s1:0", recommendation },
        { circuitId: "s1:1", recommendation: null },
      ]),
    ],
    [prompt, "Thanks, and what about the second circuit?"],
  );

  expect(JSON.parse(first!).circuits).toHaveLength(2);
  expect(JSON.parse(second!)).toEqual({ error: "The heating analysis was not read." });
});

test.each([
  [{ error: "graphql_unauthorized" }, { error: "graphql_unauthorized" }],
  [
    { error: "graphql_rate_limited", retryAfter: "60" },
    { error: "graphql_rate_limited", retryAfter: "60" },
  ],
  [{ data: { vaillant: { system: null } } }, { error: "heating_system_not_found" }],
])("a failed analysis read is the reply's error, not a vague one %#", async (result, expected) => {
  const failing: GraphqlClient = async () => result;
  const agent = createHeatingCurveAnalyst({
    model: new ScriptedModel([
      call("get_heating_analysis", { systemId: "s1" }),
      advice([{ circuitId: "s1:0", recommendation: null }]),
    ]),
    client: failing,
  });
  const runner = new InMemoryRunner({ agent, appName: "domu-test" });
  const session = await runner.sessionService.createSession({
    appName: "domu-test",
    userId: "test-user",
  });
  let reply = "";
  for await (const event of runner.runAsync({
    userId: "test-user",
    sessionId: session.id,
    newMessage: { role: "user", parts: [{ text: prompt }] },
  }))
    if (isFinalResponse(event) && event.content?.parts?.length) reply = stringifyContent(event);

  expect(JSON.parse(reply)).toEqual(expected);
});

test("a final reply that is not JSON is reported as unusable advice, not as a parser error", async () => {
  const { reply } = await run([
    call("get_heating_analysis", { systemId: "s1" }),
    { content: { role: "model", parts: [{ text: "I cannot help with that." }] } },
  ]);

  expect(JSON.parse(reply)).toEqual({ error: "The agent's advice was missing or not valid JSON." });
});
