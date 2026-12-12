import { describe, expect, test } from "bun:test";

import {
  FunctionTool,
  InMemorySessionService,
  LlmAgent,
  Runner,
  isBaseLlm,
  type Event,
  type LlmRequest,
} from "@google/adk";
import { FinishReason, Type } from "@google/genai";
import { z } from "zod";

import { createRoutedLlm, runWithModel } from "./model";
import { OpenAiLlm, chatCompletionsUrlFor, responsesUrlFor, toJsonSchema } from "./openai-llm";

// A provider that is not OpenAI's own platform, so it is called on /chat/completions.
const compatUrl = "https://compat.example.com/v1";

const sseResponse = (chunks: string[]) =>
  new Response(
    new ReadableStream({
      start(controller) {
        const enc = new TextEncoder();
        for (const chunk of chunks) {
          controller.enqueue(enc.encode(`data: ${chunk}\n\n`));
        }
        controller.enqueue(enc.encode("data: [DONE]\n\n"));
        controller.close();
      },
    }),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );

describe("OpenAiLlm URL and schema helpers", () => {
  test("chatCompletionsUrlFor appends /v1 for empty paths and preserves query strings", () => {
    expect(chatCompletionsUrlFor()).toBe("https://api.openai.com/v1/chat/completions");
    expect(chatCompletionsUrlFor("https://proxy.example.com")).toBe(
      "https://proxy.example.com/v1/chat/completions",
    );
    expect(chatCompletionsUrlFor("https://openrouter.ai/api/v1/")).toBe(
      "https://openrouter.ai/api/v1/chat/completions",
    );
    expect(
      chatCompletionsUrlFor(
        "https://my.openai.azure.com/openai/deployments/gpt4?api-version=2024-02-01",
      ),
    ).toBe(
      "https://my.openai.azure.com/openai/deployments/gpt4/chat/completions?api-version=2024-02-01",
    );
  });

  test("toJsonSchema recursively converts Gemini Type enums including NULL and drops TYPE_UNSPECIFIED", () => {
    expect(
      toJsonSchema({
        type: Type.OBJECT,
        propertyOrdering: ["a", "b"],
        properties: {
          a: { type: Type.STRING },
          b: { type: Type.ARRAY, items: { type: Type.NULL } },
          c: { anyOf: [{ type: Type.INTEGER }, { type: Type.TYPE_UNSPECIFIED }] },
        },
        required: ["a"],
      }),
    ).toEqual({
      type: "object",
      properties: {
        a: { type: "string" },
        b: { type: "array", items: { type: "null" } },
        c: { anyOf: [{ type: "integer" }, {}] },
      },
      required: ["a"],
    });
  });

  test("toJsonSchema turns the int64 strings ADK writes for zod limits into integers", () => {
    const { outputSchema } = new LlmAgent({
      name: "limits",
      model: "m",
      outputSchema: z.object({
        text: z.string().min(1).max(20),
        list: z.array(z.string().min(2)).min(1).max(5),
      }),
    });

    expect(toJsonSchema(outputSchema)).toMatchObject({
      properties: {
        text: { minLength: 1, maxLength: 20 },
        list: { minItems: 1, maxItems: 5, items: { minLength: 2 } },
      },
    });
  });
});

describe("OpenAiLlm", () => {
  test("sends reasoning_effort only when it is configured", async () => {
    const bodies: Record<string, unknown>[] = [];
    const ask = async (reasoningEffort?: "none") => {
      const llm = new OpenAiLlm({
        model: "gpt-6-luna",
        baseUrl: "https://api.example.com/v1",
        ...(reasoningEffort && { reasoningEffort }),
        fetcher: async (_url, init) => {
          bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return Response.json({
            choices: [{ message: { content: "ok" }, finish_reason: "stop" }],
          });
        },
      });
      const request = {
        model: "gpt-6-luna",
        contents: [{ role: "user", parts: [{ text: "hi" }] }],
        toolsDict: {},
        liveConnectConfig: {},
      } as unknown as LlmRequest;
      for await (const _response of llm.generateContentAsync(request)) void _response;
    };

    await ask();
    await ask("none");

    expect(bodies[0]).not.toHaveProperty("reasoning_effort");
    expect(bodies[1]).toMatchObject({ reasoning_effort: "none" });
  });

  test("is a BaseLlm, omits Authorization when apiKey is absent, and forwards system/history/images/tools/response_format", async () => {
    let seenUrl = "";
    let seenHeaders: Record<string, string> = {};
    let seenBody: Record<string, unknown> = {};

    const llm = new OpenAiLlm({
      model: "llama3.2",
      baseUrl: "https://ollama.example.com/v1",
      fetcher: async (url, init) => {
        seenUrl = url;
        seenHeaders = Object.fromEntries(new Headers(init?.headers).entries());
        seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Response.json({
          choices: [
            {
              message: {
                reasoning_content: "thinking step",
                content: '{"answer":"done"}',
              },
              finish_reason: "stop",
            },
          ],
          usage: {
            prompt_tokens: 12,
            completion_tokens: 8,
            total_tokens: 20,
            prompt_tokens_details: { cached_tokens: 3 },
            completion_tokens_details: { reasoning_tokens: 4 },
          },
        });
      },
    });
    expect(isBaseLlm(llm)).toBe(true);

    const request = {
      model: "llama3.2",
      contents: [
        {
          role: "user",
          parts: [
            { text: "Look at this" },
            { inlineData: { mimeType: "image/png", data: "AAAA" } },
          ],
        },
        {
          role: "model",
          parts: [
            { text: "hidden reasoning", thought: true },
            { functionCall: { name: "ping", args: {} } },
          ],
        },
        {
          role: "user",
          parts: [{ functionResponse: { name: "ping", response: { ok: true } } }],
        },
      ],
      toolsDict: {},
      liveConnectConfig: {},
      config: {
        systemInstruction: "Be terse.",
        temperature: 0.2,
        maxOutputTokens: 256,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: { answer: { type: Type.STRING } },
          required: ["answer"],
        },
        tools: [
          {
            functionDeclarations: [{ name: "ping", description: "Zero-arg tool" }],
          },
        ],
      },
    } as unknown as LlmRequest;

    const responses = [];
    for await (const res of llm.generateContentAsync(request, false)) {
      responses.push(res);
    }

    expect(seenUrl).toBe("https://ollama.example.com/v1/chat/completions");
    expect(seenHeaders.authorization).toBeUndefined();
    expect(seenBody.messages).toEqual([
      { role: "system", content: "Be terse." },
      {
        role: "user",
        content: [
          { type: "text", text: "Look at this" },
          { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
        ],
      },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          { id: "call_1", type: "function", function: { name: "ping", arguments: "{}" } },
        ],
      },
      { role: "tool", tool_call_id: "call_1", content: '{"ok":true}' },
    ]);
    expect(seenBody.tools).toEqual([
      {
        type: "function",
        function: {
          name: "ping",
          description: "Zero-arg tool",
          parameters: { type: "object", properties: {} },
        },
      },
    ]);
    expect(seenBody.response_format).toEqual({
      type: "json_schema",
      json_schema: {
        name: "response",
        schema: {
          type: "object",
          properties: { answer: { type: "string" } },
          required: ["answer"],
        },
      },
    });
    expect(seenBody.temperature).toBe(0.2);
    expect(seenBody.max_tokens).toBe(256);

    expect(responses).toEqual([
      {
        content: {
          role: "model",
          parts: [{ text: "thinking step", thought: true }, { text: '{"answer":"done"}' }],
        },
        finishReason: FinishReason.STOP,
        usageMetadata: {
          promptTokenCount: 12,
          candidatesTokenCount: 8,
          totalTokenCount: 20,
          cachedContentTokenCount: 3,
          thoughtsTokenCount: 4,
        },
      },
    ]);
  });

  test("assembles SSE streaming deltas including indexed parallel tool calls", async () => {
    const llm = new OpenAiLlm({
      model: "gpt-4o",
      apiKey: "sk-test-secret",
      baseUrl: compatUrl,
      fetcher: async () =>
        sseResponse([
          JSON.stringify({ choices: [{ delta: { reasoning: "plan " } }] }),
          JSON.stringify({ choices: [{ delta: { content: "Checking" } }] }),
          JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    { index: 0, id: "tc_a", function: { name: "first", arguments: '{"x":' } },
                    { index: 1, id: "tc_b", function: { name: "second", arguments: '{"y":2}' } },
                  ],
                },
              },
            ],
          }),
          JSON.stringify({
            choices: [
              {
                delta: { tool_calls: [{ index: 0, function: { arguments: "1}" } }] },
                finish_reason: "tool_calls",
              },
            ],
            usage: { prompt_tokens: 5, completion_tokens: 6, total_tokens: 11 },
          }),
        ]),
    });

    const out = [];
    for await (const chunk of llm.generateContentAsync(
      {
        contents: [{ role: "user", parts: [{ text: "go" }] }],
        toolsDict: {},
        liveConnectConfig: {},
      } as LlmRequest,
      true,
    )) {
      out.push(chunk);
    }

    expect(out.slice(0, 2)).toEqual([
      {
        content: { role: "model", parts: [{ text: "plan ", thought: true }] },
        partial: true,
        turnComplete: false,
      },
      {
        content: { role: "model", parts: [{ text: "Checking" }] },
        partial: true,
        turnComplete: false,
      },
    ]);
    expect(out.at(-1)).toEqual({
      content: {
        role: "model",
        parts: [
          { text: "plan ", thought: true },
          { text: "Checking" },
          { functionCall: { id: "tc_a", name: "first", args: { x: 1 } } },
          { functionCall: { id: "tc_b", name: "second", args: { y: 2 } } },
        ],
      },
      partial: false,
      turnComplete: true,
      finishReason: FinishReason.STOP,
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 6, totalTokenCount: 11 },
    });
  });

  test("rejects private DNS targets, malformed tool JSON, live connect, and redacts apiKey from errors", async () => {
    const blocked = new OpenAiLlm({
      model: "gpt-4o",
      apiKey: "sk-never-leak-this",
      baseUrl: "https://rebind.example.com/v1",
      resolver: async () => [{ address: "169.254.169.254", family: 4 }],
      fetcher: async () => Response.json({}),
    });
    const req = {
      contents: [{ role: "user", parts: [{ text: "hi" }] }],
      toolsDict: {},
      liveConnectConfig: {},
    } as LlmRequest;
    await expect(blocked.generateContentAsync(req).next()).rejects.toThrow("Blocked OpenAI");

    const badJson = new OpenAiLlm({
      model: "gpt-4o",
      apiKey: "sk-never-leak-this",
      baseUrl: compatUrl,
      fetcher: async () =>
        Response.json({
          choices: [
            {
              message: {
                content: null,
                tool_calls: [{ id: "1", function: { name: "broken", arguments: "{oops" } }],
              },
            },
          ],
        }),
    });
    await expect(badJson.generateContentAsync(req).next()).rejects.toThrow(
      'Invalid JSON arguments for tool "broken"',
    );

    const failing = new OpenAiLlm({
      model: "gpt-4o",
      apiKey: "sk-super-secret-value",
      fetcher: async () =>
        new Response(
          JSON.stringify({
            error: {
              message: `Incorrect key sk-super-secret-value provided ${"x".repeat(400)}`,
            },
          }),
          { status: 401 },
        ),
    });
    const err = await failing
      .generateContentAsync(req)
      .next()
      .then(
        () => undefined,
        (e) => e as Error,
      );
    expect(err).toBeInstanceOf(Error);
    expect(err?.message).toContain("OpenAI request failed (401): Incorrect key [REDACTED]");
    expect(err?.message).not.toContain("sk-super-secret-value");
    expect(err!.message.length).toBeLessThanOrEqual(340);

    const boundedJson = new OpenAiLlm({
      model: "gpt-4o",
      apiKey: "sk-limit",
      maxResponseBytes: 50,
      fetcher: async () => Response.json({ choices: [{ message: { content: "x".repeat(200) } }] }),
    });
    await expect(boundedJson.generateContentAsync(req, false).next()).rejects.toThrow("size limit");

    let cancelled = false;
    const boundedStream = new OpenAiLlm({
      model: "gpt-4o",
      apiKey: "sk-limit",
      maxResponseBytes: 40,
      fetcher: async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(`data: ${"x".repeat(80)}\n\n`));
            },
            cancel() {
              cancelled = true;
            },
          }),
        ),
    });
    await expect(boundedStream.generateContentAsync(req, true).next()).rejects.toThrow(
      "size limit",
    );
    expect(cancelled).toBe(true);

    let earlyCancelled = false;
    const earlyAbortStream = new OpenAiLlm({
      model: "gpt-4o",
      apiKey: "sk-early",
      baseUrl: compatUrl,
      fetcher: async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode(
                  `data: ${JSON.stringify({ choices: [{ delta: { content: "hi" } }] })}\n\n`,
                ),
              );
            },
            cancel() {
              earlyCancelled = true;
            },
          }),
        ),
    });
    const iter = earlyAbortStream.generateContentAsync(req, true);
    expect((await iter.next()).value?.content?.parts?.[0]?.text).toBe("hi");
    await iter.return();
    expect(earlyCancelled).toBe(true);

    await expect(failing.connect(req)).rejects.toThrow("do not support live connections");
  });

  test("executes a full ADK Runner turn with tools and outputSchema via RunModelLlm", async () => {
    const requests: Array<{ tools?: unknown[]; messages?: ChatMessage[] }> = [];
    let turn = 0;
    const openai = new OpenAiLlm({
      model: "gpt-4o",
      apiKey: "sk-runner-test",
      baseUrl: compatUrl,
      fetcher: async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as {
          tools?: unknown[];
          messages?: ChatMessage[];
        };
        requests.push(body);
        turn += 1;
        if (turn === 1) {
          return Response.json({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    { id: "tc_1", function: { name: "lookup", arguments: '{"q":"sky"}' } },
                  ],
                },
                finish_reason: "tool_calls",
              },
            ],
          });
        }
        return Response.json({
          choices: [
            {
              message: {
                content: null,
                tool_calls: [
                  {
                    id: "tc_2",
                    function: { name: "set_model_response", arguments: '{"answer":"blue"}' },
                  },
                ],
              },
              finish_reason: "tool_calls",
            },
          ],
        });
      },
    });

    const lookupTool = new FunctionTool({
      name: "lookup",
      description: "Look up a fact",
      parameters: z.object({ q: z.string() }),
      execute: async ({ q }) => ({ result: `${q} is blue` }),
    });
    const agent = new LlmAgent({
      name: "helper",
      model: createRoutedLlm("gemini-2.5-flash", () => {
        throw new Error("should not call fallback");
      }),
      tools: [lookupTool],
      outputSchema: z.object({ answer: z.string() }),
    });

    const sessionService = new InMemorySessionService();
    const session = await sessionService.createSession({ appName: "app", userId: "u1" });
    const runner = new Runner({ appName: "app", agent, sessionService });
    const events: Event[] = [];
    await runWithModel(openai, async () => {
      for await (const event of runner.runAsync({
        userId: "u1",
        sessionId: session.id,
        newMessage: { role: "user", parts: [{ text: "What color is the sky?" }] },
      })) {
        events.push(event);
      }
    });

    expect(requests).toHaveLength(2);
    const toolNames = (requests[0]!.tools as Array<{ function: { name: string } }>).map(
      (t) => t.function.name,
    );
    expect(toolNames).toContain("lookup");
    expect(toolNames).toContain("set_model_response");
    expect(events.at(-1)?.content?.parts?.[0]?.text).toBe('{"answer":"blue"}');
  });
});

type ChatMessage = { role: string; content: unknown };

test("a failed request names the provider and model when the provider has a name, else says OpenAI", async () => {
  const req = {
    contents: [{ role: "user", parts: [{ text: "hi" }] }],
    toolsDict: {},
    liveConnectConfig: {},
  } as LlmRequest;
  const refuse = async () =>
    Response.json({ error: { message: "I can't help with this." } }, { status: 400 });
  const failure = async (providerName?: string) =>
    (
      await new OpenAiLlm({
        model: "mercury-3",
        apiKey: "sk-test",
        fetcher: refuse,
        ...(providerName !== undefined && { providerName }),
      })
        .generateContentAsync(req)
        .next()
        .then(
          () => undefined,
          (e) => e as Error,
        )
    )?.message;
  expect(await failure("Inception Labs")).toBe(
    "Inception Labs (mercury-3) request failed (400): I can't help with this.",
  );
  expect(await failure()).toBe("OpenAI request failed (400): I can't help with this.");
});

describe("OpenAiLlm on the Responses API", () => {
  const request = (config?: Record<string, unknown>) =>
    ({
      contents: [{ role: "user", parts: [{ text: "hi" }] }],
      toolsDict: {},
      liveConnectConfig: {},
      ...(config && { config }),
    }) as unknown as LlmRequest;
  const collect = async (llm: OpenAiLlm, req: LlmRequest, stream = false) => {
    const out = [];
    for await (const response of llm.generateContentAsync(req, stream)) out.push(response);
    return out;
  };

  test("only OpenAI's own base URL uses /responses; compatible providers keep /chat/completions", async () => {
    const urls: string[] = [];
    const ask = async (baseUrl?: string) => {
      const llm = new OpenAiLlm({
        model: "m",
        ...(baseUrl && { baseUrl }),
        fetcher: async (url) => {
          urls.push(url);
          return Response.json({});
        },
      });
      await collect(llm, request());
    };

    await ask();
    await ask("https://api.openai.com/v1");
    await ask(compatUrl);

    expect(urls).toEqual([
      "https://api.openai.com/v1/responses",
      "https://api.openai.com/v1/responses",
      `${compatUrl}/chat/completions`,
    ]);
  });

  test("sends function tools together with reasoning.effort, as the Responses API takes them", async () => {
    let body: Record<string, unknown> = {};
    const llm = new OpenAiLlm({
      model: "gpt-6-luna",
      reasoningEffort: "low",
      fetcher: async (_url, init) => {
        body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Response.json({ status: "completed", output: [] });
      },
    });
    const req = {
      contents: [
        {
          role: "user",
          parts: [{ text: "Look" }, { inlineData: { mimeType: "image/png", data: "AAAA" } }],
        },
        {
          role: "model",
          parts: [
            { text: "hidden", thought: true },
            { text: "Checking" },
            { functionCall: { name: "ping", args: { a: 1 } } },
          ],
        },
        { role: "user", parts: [{ functionResponse: { name: "ping", response: { ok: true } } }] },
      ],
      toolsDict: {},
      liveConnectConfig: {},
      config: {
        systemInstruction: "Be terse.",
        temperature: 0.2,
        maxOutputTokens: 256,
        seed: 7,
        stopSequences: ["x"],
        responseMimeType: "application/json",
        responseSchema: { type: Type.OBJECT, properties: { answer: { type: Type.STRING } } },
        tools: [{ functionDeclarations: [{ name: "ping", description: "Zero-arg tool" }] }],
      },
    } as unknown as LlmRequest;

    await collect(llm, req);

    expect(body).toEqual({
      model: "gpt-6-luna",
      stream: false,
      store: false,
      instructions: "Be terse.",
      input: [
        {
          role: "user",
          content: [
            { type: "input_text", text: "Look" },
            { type: "input_image", image_url: "data:image/png;base64,AAAA" },
          ],
        },
        { role: "assistant", content: "Checking" },
        { type: "function_call", call_id: "call_1", name: "ping", arguments: '{"a":1}' },
        { type: "function_call_output", call_id: "call_1", output: '{"ok":true}' },
      ],
      tools: [
        {
          type: "function",
          name: "ping",
          description: "Zero-arg tool",
          parameters: { type: "object", properties: {} },
          strict: false,
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "response",
          schema: { type: "object", properties: { answer: { type: "string" } } },
          strict: false,
        },
      },
      reasoning: { effort: "low" },
      temperature: 0.2,
      max_output_tokens: 256,
    });
  });

  test("turns a response into text, tool calls, finish reason and usage", async () => {
    const llm = new OpenAiLlm({
      model: "gpt-6-luna",
      fetcher: async () =>
        Response.json({
          status: "completed",
          output: [
            { type: "reasoning", summary: [{ type: "summary_text", text: "plan" }] },
            { type: "message", content: [{ type: "output_text", text: "Checking" }] },
            { type: "function_call", call_id: "c1", name: "ping", arguments: '{"x":1}' },
          ],
          usage: {
            input_tokens: 5,
            output_tokens: 6,
            total_tokens: 11,
            input_tokens_details: { cached_tokens: 2 },
            output_tokens_details: { reasoning_tokens: 3 },
          },
        }),
    });

    expect(await collect(llm, request())).toEqual([
      {
        content: {
          role: "model",
          parts: [
            { text: "plan", thought: true },
            { text: "Checking" },
            { functionCall: { id: "c1", name: "ping", args: { x: 1 } } },
          ],
        },
        finishReason: FinishReason.STOP,
        usageMetadata: {
          promptTokenCount: 5,
          candidatesTokenCount: 6,
          totalTokenCount: 11,
          cachedContentTokenCount: 2,
          thoughtsTokenCount: 3,
        },
      },
    ]);
  });

  test("assembles a stream of Responses events", async () => {
    const llm = new OpenAiLlm({
      model: "gpt-6-luna",
      fetcher: async () =>
        sseResponse([
          JSON.stringify({ type: "response.created", response: { status: "in_progress" } }),
          JSON.stringify({ type: "response.output_text.delta", delta: "Check" }),
          JSON.stringify({ type: "response.output_text.delta", delta: "ing" }),
          JSON.stringify({
            type: "response.output_item.done",
            output_index: 1,
            item: { type: "function_call", call_id: "c1", name: "ping", arguments: '{"x":1}' },
          }),
          JSON.stringify({
            type: "response.completed",
            response: {
              status: "completed",
              usage: { input_tokens: 5, output_tokens: 6, total_tokens: 11 },
            },
          }),
        ]),
    });

    const out = await collect(llm, request(), true);

    expect(out.slice(0, 2)).toEqual([
      {
        content: { role: "model", parts: [{ text: "Check" }] },
        partial: true,
        turnComplete: false,
      },
      { content: { role: "model", parts: [{ text: "ing" }] }, partial: true, turnComplete: false },
    ]);
    expect(out.at(-1)).toEqual({
      content: {
        role: "model",
        parts: [{ text: "Checking" }, { functionCall: { id: "c1", name: "ping", args: { x: 1 } } }],
      },
      partial: false,
      turnComplete: true,
      finishReason: FinishReason.STOP,
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 6, totalTokenCount: 11 },
    });
  });

  test("maps an incomplete response to its finish reason and throws on a failed one", async () => {
    const respond = (body: unknown) =>
      new OpenAiLlm({
        model: "gpt-6-luna",
        apiKey: "sk-secret",
        providerName: "OpenAI Platform",
        fetcher: async () => Response.json(body),
      });

    const [cut] = await collect(
      respond({
        status: "incomplete",
        incomplete_details: { reason: "max_output_tokens" },
        output: [{ type: "message", content: [{ type: "output_text", text: "par" }] }],
      }),
      request(),
    );
    expect(cut?.finishReason).toBe(FinishReason.MAX_TOKENS);

    await expect(
      collect(respond({ status: "failed", error: { message: "boom sk-secret" } }), request()),
    ).rejects.toThrow("OpenAI Platform (gpt-6-luna) request failed: boom [REDACTED]");
  });

  describe("streams", () => {
    const streamOf = (...events: Array<Record<string, unknown>>) =>
      new OpenAiLlm({
        model: "gpt-6-luna",
        apiKey: "sk-secret",
        providerName: "OpenAI Platform",
        fetcher: async () => sseResponse(events.map((event) => JSON.stringify(event))),
      });
    const delta = (type: string, text: string) => ({ type, delta: text });

    test("a failed response or an error event throws with the key redacted", async () => {
      const failed = streamOf({
        type: "response.failed",
        response: { error: { message: "boom sk-secret" } },
      });
      await expect(collect(failed, request(), true)).rejects.toThrow(
        "OpenAI Platform (gpt-6-luna) request failed: boom [REDACTED]",
      );

      const errored = streamOf({ type: "error", message: "limit sk-secret" });
      await expect(collect(errored, request(), true)).rejects.toThrow(
        "OpenAI Platform (gpt-6-luna) request failed: limit [REDACTED]",
      );
    });

    test("an incomplete response ends with its finish reason", async () => {
      const out = await collect(
        streamOf(delta("response.output_text.delta", "par"), {
          type: "response.incomplete",
          response: { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } },
        }),
        request(),
        true,
      );
      expect(out.at(-1)).toMatchObject({
        content: { parts: [{ text: "par" }] },
        finishReason: FinishReason.MAX_TOKENS,
        turnComplete: true,
      });
    });

    test("refusal and reasoning summary deltas are shown as text and thought", async () => {
      const out = await collect(
        streamOf(
          delta("response.reasoning_summary_text.delta", "plan"),
          delta("response.refusal.delta", "No."),
          { type: "response.completed", response: { status: "completed" } },
        ),
        request(),
        true,
      );
      expect(out.at(-1)?.content?.parts).toEqual([
        { text: "plan", thought: true },
        { text: "No." },
      ]);
    });

    test("a stream that ends before the response completes throws instead of passing as finished", async () => {
      const cut = streamOf(delta("response.output_text.delta", "par"));
      await expect(collect(cut, request(), true)).rejects.toThrow(
        "OpenAI Platform (gpt-6-luna) request failed: the stream ended before the response completed",
      );
    });
  });

  test("responsesUrlFor follows the base URL like chatCompletionsUrlFor", () => {
    expect(responsesUrlFor()).toBe("https://api.openai.com/v1/responses");
    expect(responsesUrlFor("https://api.openai.com/v1/")).toBe(
      "https://api.openai.com/v1/responses",
    );
    expect(responsesUrlFor("https://api.openai.com")).toBe("https://api.openai.com/v1/responses");
  });
});
