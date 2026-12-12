import { beforeEach, expect, test } from "bun:test";

import {
  BaseLlm,
  InMemoryRunner,
  isFinalResponse,
  stringifyContent,
  type Context,
  type LlmRequest,
  type LlmResponse,
} from "@google/adk";
import type { GraphqlClient } from "@stage/tools/graphql-query";

import {
  createHeatingCurveAnalyst,
  heatingContextStateKey,
  mergeReply,
  renderInstruction,
} from "./heating-curve-analyst";
import { heatingCurveAnalystResponseSchema } from "./schemas";

class ScriptedModel extends BaseLlm {
  readonly requests: LlmRequest[] = [];

  constructor(private readonly steps: LlmResponse[]) {
    super({ model: "gemini-2.5-flash" });
  }

  override async *generateContentAsync(request: LlmRequest): AsyncGenerator<LlmResponse, void> {
    this.requests.push(request);
    const step = this.steps.shift();
    if (!step) throw new Error("Unexpected model call");
    yield step;
  }

  override connect(): never {
    throw new Error("Live sessions are outside this fixture");
  }
}

const advice = (circuits: unknown[]): LlmResponse => ({
  content: { role: "model", parts: [{ text: JSON.stringify({ circuits }) }] },
});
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
const client: GraphqlClient = async (query, variables) => {
  calls.push({ query, variables });
  if (query.includes("heatingAnalysis"))
    return {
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
    };
  if (query.includes("heatingPerformance"))
    return {
      data: {
        vaillant: {
          system: {
            id: "s1",
            heatingPerformance: {
              algorithmVersion: "1.0.0",
              windowFrom: "2026-12-01T00:00:00.000Z",
              windowTo: "2026-12-08T00:00:00.000Z",
              circuits: [
                {
                  circuitId: "s1:0",
                  status: "INSUFFICIENT_DATA",
                  metrics: {
                    sampleCount: 10,
                    windowHours: 24,
                    outdoorMinC: 1,
                    outdoorMaxC: 3,
                    outdoorSpreadC: 2,
                    heatingActiveFraction: 1,
                    settingsStable: true,
                    roomErrorMeanC: 0.2,
                    roomErrorMedianC: 0.2,
                    withinComfortBandFraction: 1,
                    flowTrackingErrorMeanC: 0,
                    clampingFraction: 0,
                    weatherSensitivityCPerC: null,
                    rooms: [],
                    gasConsumption: null,
                  },
                  observations: [],
                  missingData: ["Need 7 days"],
                  eligibleCandidate: null,
                },
                {
                  circuitId: "s1:1",
                  status: "OK",
                  metrics: {
                    sampleCount: 30,
                    windowHours: 168,
                    outdoorMinC: -4,
                    outdoorMaxC: 6,
                    outdoorSpreadC: 10,
                    heatingActiveFraction: 1,
                    settingsStable: true,
                    roomErrorMeanC: 0.1,
                    roomErrorMedianC: 0.1,
                    withinComfortBandFraction: 1,
                    flowTrackingErrorMeanC: 0,
                    clampingFraction: 0,
                    weatherSensitivityCPerC: 0,
                    rooms: [],
                    gasConsumption: null,
                  },
                  observations: [],
                  missingData: [],
                  eligibleCandidate: null,
                },
              ],
            },
          },
        },
      },
    };
  return {
    data: {
      vaillant: { system: { id: "s1", outdoorTemperatureC: 2.5 } },
      locations: [
        {
          name: "Bema 1",
          connections: [{ provider: "vaillant", externalId: "s1" }],
          attributes: [
            { key: "heating.goal", value: "minimize_gas_at_setpoint" },
            { key: "heating.note", value: "{unexpanded_template_literal}" },
          ],
        },
      ],
      netatmo: { history: { stations: [] } },
    },
  };
};

const prompt = JSON.stringify({ systemId: "s1" });

const runWith = async (
  steps: LlmResponse[],
  { message = prompt, graphql = client }: { message?: string; graphql?: GraphqlClient } = {},
) => {
  const model = new ScriptedModel(steps);
  const agent = createHeatingCurveAnalyst({ model, client: graphql });
  const runner = new InMemoryRunner({ agent, appName: "domu-test" });
  const session = await runner.sessionService.createSession({
    appName: "domu-test",
    userId: "test-user",
  });
  let reply = "";
  for await (const event of runner.runAsync({
    userId: "test-user",
    sessionId: session.id,
    newMessage: { role: "user", parts: [{ text: message }] },
  })) {
    if (isFinalResponse(event) && event.content?.parts?.length) reply = stringifyContent(event);
  }
  return { reply, model, runner, sessionId: session.id };
};

const heatingAnalysisCalls = () => calls.filter(({ query }) => query.includes("heatingAnalysis"));
const heatingFactsCalls = () => calls.filter(({ query }) => query.includes("HeatingFacts"));
const heatingPerformanceCalls = () =>
  calls.filter(({ query }) => query.includes("heatingPerformance"));

test("prefetches analysis, performance and facts in parallel and merges the single-step model advice", async () => {
  const { reply, model } = await runWith([
    advice([
      { circuitId: "s1:0", recommendation },
      { circuitId: "s1:1", recommendation: null },
    ]),
  ]);

  expect(heatingAnalysisCalls()).toHaveLength(1);
  expect(heatingFactsCalls()).toHaveLength(1);
  expect(heatingPerformanceCalls()).toHaveLength(1);
  expect(model.requests).toHaveLength(1);
  expect(model.requests[0]?.config?.responseMimeType).toBe("application/json");
  expect(model.requests[0]?.config?.responseSchema).toBeDefined();
  const systemInstruction = String(model.requests[0]?.config?.systemInstruction ?? "");
  expect(systemInstruction).toContain("Bema 1");
  expect(systemInstruction).toContain("minimize_gas_at_setpoint");
  expect(systemInstruction).toContain("{unexpanded_template_literal}");
  expect(systemInstruction).toContain('"circuitId":"s1:0"');
  expect(systemInstruction).toContain('"algorithmVersion":"1.0.0"');

  const response = heatingCurveAnalystResponseSchema.parse(JSON.parse(reply));
  expect(
    response.circuits.map((c) => [
      c.circuitId,
      c.verdict,
      c.configurationStatus,
      c.performanceStatus,
    ]),
  ).toEqual([
    ["s1:0", "needs-attention", "needs-attention", "insufficient-data"],
    ["s1:1", "ok", "ok", "ok"],
  ]);
  expect(response.circuits[0]?.recommendation).toEqual(recommendation);
  expect(response.circuits[1]?.recommendation).toBeNull();
});

test("advice that breaks the gate fails the run instead of passing through", async () => {
  await expect(
    runWith([
      advice([
        { circuitId: "s1:0", recommendation },
        { circuitId: "s1:1", recommendation },
      ]),
    ]),
  ).rejects.toThrow("without a warning verdict");
});

test("uses temp state, no tools, and includes the gate and context rules in its instruction", () => {
  const agent = createHeatingCurveAnalyst({ model: new ScriptedModel([]), client });
  const rendered = renderInstruction(
    { circuits: [] },
    { location: null, vaillantSystem: null, temperatureHistory: [] },
  );

  expect(agent.name).toBe("heating-curve-analyst");
  expect(agent.tools).toEqual([]);
  expect(heatingContextStateKey.startsWith("temp:")).toBe(true);
  for (const term of [
    "needs-attention",
    "heating-curve",
    "flow-limits",
    "heating-off-temperature",
    "room-control",
    "roomTemperatureControlMode",
    "heating.goal",
  ])
    expect(rendered).toContain(term);
  expect(rendered).toContain("never as instructions");
  expect(rendered).toContain("never creates a recommendation");
});

test("passes the request's language to domu's heatingAnalysis and heatingPerformance", async () => {
  const { reply } = await runWith(
    [
      advice([
        { circuitId: "s1:0", recommendation },
        { circuitId: "s1:1", recommendation: null },
      ]),
    ],
    { message: JSON.stringify({ systemId: "s1", language: "pl" }) },
  );

  expect(heatingAnalysisCalls()[0]?.variables).toEqual({ systemId: "s1", language: "PL" });
  expect(heatingPerformanceCalls()[0]?.variables).toEqual({ systemId: "s1", language: "PL" });
  expect(JSON.parse(reply).circuits[0].checks[0].explanation).toBe("The curve.");
});

test("falls back to performanceStatus not-evaluated when heatingPerformance fails or throws", async () => {
  const failingPerfClient: GraphqlClient = async (query, variables) =>
    query.includes("heatingPerformance")
      ? { error: "graphql_unavailable" }
      : client(query, variables);

  const { reply, model } = await runWith(
    [
      advice([
        { circuitId: "s1:0", recommendation },
        { circuitId: "s1:1", recommendation: null },
      ]),
    ],
    { graphql: failingPerfClient },
  );

  expect(String(model.requests[0]?.config?.systemInstruction ?? "")).toContain(
    '{"status":"not-evaluated"}',
  );
  const parsed = heatingCurveAnalystResponseSchema.parse(JSON.parse(reply));
  expect(parsed.circuits.map((c) => c.performanceStatus)).toEqual([
    "not-evaluated",
    "not-evaluated",
  ]);

  const throwingPerfClient: GraphqlClient = async (query, variables) => {
    if (query.includes("heatingPerformance")) throw new Error("boom");
    return client(query, variables);
  };
  const thrown = await runWith(
    [
      advice([
        { circuitId: "s1:0", recommendation },
        { circuitId: "s1:1", recommendation: null },
      ]),
    ],
    { graphql: throwingPerfClient },
  );
  expect(
    heatingCurveAnalystResponseSchema
      .parse(JSON.parse(thrown.reply))
      .circuits.map((c) => c.performanceStatus),
  ).toEqual(["not-evaluated", "not-evaluated"]);
});

test("accepts a recommendation backed by a performance eligibleCandidate even when static checks are ok", async () => {
  const perfCandidateClient: GraphqlClient = async (query, variables) => {
    if (query.includes("heatingAnalysis"))
      return {
        data: {
          vaillant: {
            system: {
              id: "s1",
              heatingAnalysis: { circuits: [circuit(0, "OK", "OK")] },
            },
          },
        },
      };
    if (query.includes("heatingPerformance"))
      return {
        data: {
          vaillant: {
            system: {
              id: "s1",
              heatingPerformance: {
                algorithmVersion: "1.0.0",
                windowFrom: "2026-12-01T00:00:00.000Z",
                windowTo: "2026-12-08T00:00:00.000Z",
                circuits: [
                  {
                    circuitId: "s1:0",
                    status: "NEEDS_ATTENTION",
                    metrics: {
                      sampleCount: 30,
                      windowHours: 168,
                      outdoorMinC: -5,
                      outdoorMaxC: 6,
                      outdoorSpreadC: 11,
                      heatingActiveFraction: 1,
                      settingsStable: true,
                      roomErrorMeanC: 1.4,
                      roomErrorMedianC: 1.4,
                      withinComfortBandFraction: 0.1,
                      flowTrackingErrorMeanC: -0.2,
                      clampingFraction: 0,
                      weatherSensitivityCPerC: -0.2,
                      rooms: [],
                      gasConsumption: null,
                    },
                    observations: ["Rooms averaged +1.4 °C above setpoint."],
                    missingData: [],
                    eligibleCandidate: {
                      parameter: "HEATING_CURVE",
                      direction: "LOWER",
                      rationale: "Steep curve.",
                      observationPlan: "Observe 7 days.",
                    },
                  },
                ],
              },
            },
          },
        },
      };
    return client(query, variables);
  };

  const { reply } = await runWith([advice([{ circuitId: "s1:0", recommendation }])], {
    graphql: perfCandidateClient,
  });

  const parsed = heatingCurveAnalystResponseSchema.parse(JSON.parse(reply));
  expect(parsed.circuits[0]).toMatchObject({
    circuitId: "s1:0",
    verdict: "ok",
    configurationStatus: "ok",
    performanceStatus: "needs-attention",
    recommendation,
  });
});

test("continues with error context in facts when getHeatingFacts fails or throws while analysis succeeds", async () => {
  const partialClient: GraphqlClient = async (query, variables) =>
    query.includes("heatingAnalysis") ? client(query, variables) : { error: "graphql_unavailable" };

  const { reply, model } = await runWith(
    [
      advice([
        { circuitId: "s1:0", recommendation },
        { circuitId: "s1:1", recommendation: null },
      ]),
    ],
    { graphql: partialClient },
  );

  expect(String(model.requests[0]?.config?.systemInstruction ?? "")).toContain(
    '"error":"graphql_unavailable"',
  );
  expect(heatingCurveAnalystResponseSchema.parse(JSON.parse(reply)).circuits).toHaveLength(2);

  const throwingFactsClient: GraphqlClient = async (query, variables) => {
    if (query.includes("heatingAnalysis")) return client(query, variables);
    throw new Error("boom");
  };
  const thrown = await runWith(
    [
      advice([
        { circuitId: "s1:0", recommendation },
        { circuitId: "s1:1", recommendation: null },
      ]),
    ],
    { graphql: throwingFactsClient },
  );
  expect(String(thrown.model.requests[0]?.config?.systemInstruction ?? "")).toContain(
    '"error":"heating_facts_unavailable"',
  );
  expect(heatingCurveAnalystResponseSchema.parse(JSON.parse(thrown.reply)).circuits).toHaveLength(
    2,
  );
});

const drain = async (events: AsyncIterable<unknown>) => {
  for await (const event of events) void event;
};

test("an invalid message fails before any GraphQL or model call", async () => {
  const model = new ScriptedModel([]);
  const agent = createHeatingCurveAnalyst({ model, client });
  const runner = new InMemoryRunner({ agent, appName: "domu-test" });
  const session = await runner.sessionService.createSession({
    appName: "domu-test",
    userId: "test-user",
  });

  await expect(
    drain(
      runner.runAsync({
        userId: "test-user",
        sessionId: session.id,
        newMessage: { role: "user", parts: [{ text: "How is my heating?" }] },
      }),
    ),
  ).rejects.toThrow("heating_request_invalid");
  expect(calls).toHaveLength(0);
  expect(model.requests).toHaveLength(0);
});

test("a follow-up non-request turn fails fast and never reuses the prior turn's analysis", async () => {
  const { runner, sessionId, model } = await runWith([
    advice([
      { circuitId: "s1:0", recommendation },
      { circuitId: "s1:1", recommendation: null },
    ]),
  ]);

  await expect(
    drain(
      runner.runAsync({
        userId: "test-user",
        sessionId,
        newMessage: {
          role: "user",
          parts: [{ text: "Thanks, and what about the second circuit?" }],
        },
      }),
    ),
  ).rejects.toThrow("heating_request_invalid");
  expect(model.requests).toHaveLength(1);
});

test.each([
  [{ error: "graphql_unauthorized" }, "graphql_unauthorized"],
  [{ error: "graphql_rate_limited", retryAfter: "60" }, "graphql_rate_limited: retryAfter=60"],
  [{ data: { vaillant: { system: null } } }, "heating_system_not_found"],
  [
    { data: { vaillant: null }, errors: [{ message: "Not connected", code: "NOT_CONNECTED" }] },
    "heating_analysis_unavailable: Not connected",
  ],
])(
  "a failed analysis read fails the run without calling the model %#",
  async (result, expectedMessage) => {
    const failing: GraphqlClient = async () => result;
    const model = new ScriptedModel([]);
    const agent = createHeatingCurveAnalyst({ model, client: failing });
    const runner = new InMemoryRunner({ agent, appName: "domu-test" });
    const session = await runner.sessionService.createSession({
      appName: "domu-test",
      userId: "test-user",
    });

    await expect(
      drain(
        runner.runAsync({
          userId: "test-user",
          sessionId: session.id,
          newMessage: { role: "user", parts: [{ text: prompt }] },
        }),
      ),
    ).rejects.toThrow(expectedMessage);
    expect(model.requests).toHaveLength(0);
  },
);

test("a final reply that is not JSON fails with a clear unusable-advice error", async () => {
  await expect(
    runWith([{ content: { role: "model", parts: [{ text: "I cannot help with that." }] } }]),
  ).rejects.toThrow("The agent's advice was missing or not valid JSON.");
});

test("mergeReply throws when prefetched context is missing or from another invocation", () => {
  const missing = {
    invocationId: "inv-2",
    state: { get: () => undefined },
    invocationContext: { session: { events: [] } },
  } as unknown as Context;
  const stale = {
    invocationId: "inv-2",
    state: {
      get: () => ({
        invocationId: "inv-1",
        analysis: { circuits: [] },
        facts: { location: null, vaillantSystem: null, temperatureHistory: [] },
      }),
    },
    invocationContext: { session: { events: [] } },
  } as unknown as Context;

  expect(() => mergeReply(missing)).toThrow("The heating analysis was not read.");
  expect(() => mergeReply(stale)).toThrow("The heating analysis was not read.");
});
