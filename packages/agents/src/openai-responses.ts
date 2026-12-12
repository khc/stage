import type { GenerateContentConfig, Part } from "@google/genai";

import type { ChatMessage, OpenAiUsage, StreamAcc } from "./openai-llm";
import type { ReasoningEffort } from "./reasoning-effort";

// What OpenAI's /v1/responses takes and returns, converted to and from the shapes OpenAiLlm already
// builds for /chat/completions.

type ChatTool = {
  type: "function";
  function: { name: string; description?: string; parameters: Record<string, unknown> };
};
type ChatResponseFormat = {
  type: "json_schema";
  json_schema: { name: string; schema: Record<string, unknown> };
};

export type ResponsesFailure = (detail?: string) => Error;

type OutputItem = {
  type?: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  summary?: Array<{ text?: string }>;
  content?: Array<{ type?: string; text?: string; refusal?: string }>;
};
export type ResponsesPayload = {
  status?: string;
  error?: { message?: string } | null;
  incomplete_details?: { reason?: string } | null;
  output?: OutputItem[];
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    total_tokens?: number;
    input_tokens_details?: { cached_tokens?: number };
    output_tokens_details?: { reasoning_tokens?: number };
  };
};
type ResponsesEvent = {
  type?: string;
  delta?: string;
  message?: string;
  output_index?: number;
  item?: OutputItem;
  response?: ResponsesPayload;
};

const toInput = (messages: ChatMessage[]): unknown[] =>
  messages.flatMap((message): unknown[] => {
    switch (message.role) {
      case "system":
        return []; // sent as `instructions`
      case "user":
        return [
          {
            role: "user",
            content:
              typeof message.content === "string"
                ? message.content
                : message.content.map((part) =>
                    part.type === "text"
                      ? { type: "input_text", text: part.text }
                      : { type: "input_image", image_url: part.image_url.url },
                  ),
          },
        ];
      case "assistant":
        return [
          ...(message.content ? [{ role: "assistant", content: message.content }] : []),
          ...(message.tool_calls ?? []).map((call) => ({
            type: "function_call",
            call_id: call.id,
            name: call.function.name,
            arguments: call.function.arguments,
          })),
        ];
      case "tool":
        return [
          { type: "function_call_output", call_id: message.tool_call_id, output: message.content },
        ];
    }
  });

export type ResponsesBodyInput = {
  model: string;
  messages: ChatMessage[];
  instructions: string;
  tools?: ChatTool[];
  responseFormat?: ChatResponseFormat;
  reasoningEffort?: ReasoningEffort;
  stream: boolean;
  config?: GenerateContentConfig;
};

// `store: false` keeps the conversation off OpenAI's servers, as /chat/completions does. Function
// tools and the json_schema text format are `strict: false` because Responses would otherwise force
// their schema into strict mode, which rejects objects without `additionalProperties: false`.
// The API has no `seed` or `stop`, so those two are not sent.
export const toResponsesBody = ({
  model,
  messages,
  instructions,
  tools,
  responseFormat,
  reasoningEffort,
  stream,
  config,
}: ResponsesBodyInput): Record<string, unknown> => ({
  model,
  input: toInput(messages),
  stream,
  store: false,
  ...(instructions && { instructions }),
  ...(tools && {
    tools: tools.map(({ function: fn }) => ({ type: "function", ...fn, strict: false })),
  }),
  ...(responseFormat && {
    text: { format: { type: "json_schema", ...responseFormat.json_schema, strict: false } },
  }),
  ...(reasoningEffort && { reasoning: { effort: reasoningEffort } }),
  ...(config?.temperature !== undefined && { temperature: config.temperature }),
  ...(config?.maxOutputTokens !== undefined && { max_output_tokens: config.maxOutputTokens }),
  ...(config?.topP !== undefined && { top_p: config.topP }),
});

// The chat-completions finish_reason a response status stands for.
const finishReasonOf = ({ status, incomplete_details }: ResponsesPayload): string => {
  if (status !== "incomplete") return "stop";
  const reason = incomplete_details?.reason;
  return reason === "max_output_tokens"
    ? "length"
    : reason === "content_filter"
      ? reason
      : "incomplete";
};

const toUsage = (usage: ResponsesPayload["usage"]): OpenAiUsage | undefined =>
  usage && {
    ...(usage.input_tokens !== undefined && { prompt_tokens: usage.input_tokens }),
    ...(usage.output_tokens !== undefined && { completion_tokens: usage.output_tokens }),
    ...(usage.total_tokens !== undefined && { total_tokens: usage.total_tokens }),
    ...(usage.input_tokens_details?.cached_tokens !== undefined && {
      prompt_tokens_details: { cached_tokens: usage.input_tokens_details.cached_tokens },
    }),
    ...(usage.output_tokens_details?.reasoning_tokens !== undefined && {
      completion_tokens_details: { reasoning_tokens: usage.output_tokens_details.reasoning_tokens },
    }),
  };

const finish = (acc: StreamAcc, response: ResponsesPayload) => {
  acc.finishReason = finishReasonOf(response);
  const usage = toUsage(response.usage);
  if (usage) acc.usage = usage;
};

export const fromResponsesPayload = (
  payload: ResponsesPayload,
  fail: ResponsesFailure,
): StreamAcc => {
  if (payload.status === "failed") throw fail(payload.error?.message);
  const acc: StreamAcc = { reasoning: "", content: "", tools: new Map() };
  for (const [index, item] of (payload.output ?? []).entries()) {
    if (item.type === "reasoning") {
      acc.reasoning += (item.summary ?? []).map((part) => part.text ?? "").join("\n\n");
    } else if (item.type === "message") {
      acc.content += (item.content ?? []).map((part) => part.text ?? part.refusal ?? "").join("");
    } else if (item.type === "function_call") {
      acc.tools.set(index, { id: item.call_id, name: item.name ?? "", args: item.arguments ?? "" });
    }
  }
  finish(acc, payload);
  return acc;
};

// Applies one event of the response stream to `acc` and returns the parts to show at once. A function
// call is taken whole from its `output_item.done` event rather than from its argument deltas.
export const applyResponsesEvent = (
  data: string,
  acc: StreamAcc,
  fail: ResponsesFailure,
): Part[] => {
  const event = JSON.parse(data) as ResponsesEvent;
  const delta = event.delta;
  switch (event.type) {
    case "response.output_text.delta":
    case "response.refusal.delta":
      if (!delta) return [];
      acc.content += delta;
      return [{ text: delta }];
    case "response.reasoning_summary_text.delta":
      if (!delta) return [];
      acc.reasoning += delta;
      return [{ text: delta, thought: true }];
    case "response.output_item.done": {
      const item = event.item;
      if (item?.type === "function_call") {
        acc.tools.set(event.output_index ?? acc.tools.size, {
          id: item.call_id,
          name: item.name ?? "",
          args: item.arguments ?? "",
        });
      }
      return [];
    }
    case "response.completed":
    case "response.incomplete":
      if (event.response) finish(acc, event.response);
      return [];
    case "response.failed":
      throw fail(event.response?.error?.message);
    case "error":
      throw fail(event.message);
    default:
      return [];
  }
};
