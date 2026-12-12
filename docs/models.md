# AI models and providers

Stage runs agent turns through the Gemini API, Vertex AI express mode, or an OpenAI-compatible Chat Completions endpoint. Model IDs come from the job configuration or from a saved provider. Embedding and reranking models have their own settings for knowledge retrieval.

## Agent models

| Source                    | Model IDs and runtime                                                                                                                                                                                                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Job default               | Every bundled agent uses `AGENT_MODEL`, which defaults to `gemini-2.5-flash`. The job can use `GOOGLE_GENAI_USE_VERTEXAI=true` with a Google API key for express mode, for example with `AGENT_MODEL=publishers/google/models/gemini-2.5-flash`.                                                         |
| `google` provider         | The Gemini API. Discovery uses `/models` under the Gemini API base, removes the `models/` prefix, and filters out entries whose advertised methods exclude `generateContent`. Agent runs require a key and use the standard Gemini API base.                                                             |
| `google-express` provider | Vertex AI express mode. Agent runs require an express-mode API key. Model discovery returns the IDs [bundled with Stage](#vertex-ai-express-model-ids).                                                                                                                                                  |
| `openai` provider         | OpenAI or a compatible server. Discovery reads `data[].id` from `/models`. Agent runs call `/responses` when the base is `https://api.openai.com/v1` (the default) and `/chat/completions` under any other API base. The default base requires an API key. A custom base can serve models without a key. |

The OpenAI adapter translates ADK messages, tools, streaming responses, usage, and structured JSON output to and from the Responses API (OpenAI's own base) or Chat Completions (any other base). Function tools together with a reasoning effort work only on the Responses API. Compatibility depends on the features the endpoint implements for the selected model. [Default model factory](../packages/agents/src/model.ts) · [Provider discovery](../apps/control-service/src/modules/providers/providers-service.ts) · [Runtime resolver](../packages/agents/src/provider-models.ts) · [OpenAI adapter](../packages/agents/src/openai-llm.ts)

### Vertex AI express model IDs

`POST /providers/models` with `kind: "google-express"` returns these IDs from Stage's bundled list. Store the IDs you want to use on the provider before selecting one for a task or message. [Bundled list](../apps/control-service/src/modules/providers/providers-service.ts)

| Model ID                 | Variant                                    |
| ------------------------ | ------------------------------------------ |
| `gemini-2.5-flash`       | Gemini 2.5 Flash, also Stage's job default |
| `gemini-2.5-flash-image` | Gemini 2.5 Flash Image                     |
| `gemini-2.5-flash-lite`  | Gemini 2.5 Flash-Lite                      |
| `gemini-2.5-pro`         | Gemini 2.5 Pro                             |
| `gemini-3-flash-preview` | Gemini 3 Flash preview                     |
| `gemini-3-pro-image`     | Gemini 3 Pro Image                         |
| `gemini-3.1-flash-image` | Gemini 3.1 Flash Image                     |
| `gemini-3.1-pro-preview` | Gemini 3.1 Pro preview                     |

For `google` and `openai` providers, discovery queries the configured endpoint and returns up to 500 IDs. The list depends on the endpoint and credentials. Use the same ID the endpoint expects for generation.

## Save and select a model

1. In **Settings → Providers**, save a provider with its kind, credentials, and base URL if needed. The equivalent endpoints are `POST /providers` and `PATCH /providers/:providerId`.
2. Fetch the model list or enter IDs manually. Save the IDs in `models`. A model can be selected when the provider is enabled, the ID is listed in `models`, and the ID is absent from `disabledModels`.
3. Use a provider and model ID pair in `POST /tasks` as `defaultModel`, or in `POST /tasks/:taskId/run` as `model` alongside a `message`. The dashboard exposes the same choices in the task and message forms. The API key stays on the provider record, and the API returns `hasApiKey` and an optional `apiKeyHint`.

For example, the following run body starts a new session with a message and an explicit model. Add the existing `sessionId` to use the model for a follow-up turn.

```json
{
  "message": "Summarize what this task does.",
  "model": {
    "providerId": "b0cb251a-30f8-44b5-8808-40b9413c137a",
    "model": "gemini-2.5-flash"
  }
}
```

The runtime checks the message's explicit `model` first, the task's `defaultModel` second, and the job default last. The provider's `defaultModel` string is a provider field. The run chooses the ID named by the task or message reference. An explicit selection that fails the API's selectability check returns `400 unknown_model`. If an explicit selection becomes unavailable before the agent resolves it, the run fails. If a previously saved task default becomes unavailable, the runtime logs a warning and uses the job default. [API guide](api.md#run-a-task) · [Selection rules](../packages/agents/src/model-ref.ts) · [Run-time precedence](../packages/agents/src/cli.ts)

Changing a model mid-conversation can send the existing conversation to a different provider. The dashboard asks for confirmation before switching models on a session with history. [Dashboard model selection](../apps/ui/src/lib/models.ts)

## Embedding and reranking models

| Role      | Configuration                                                                                                                                                                                  | Repository example          |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Embedding | `EMBEDDING_MODEL` selects the model served at `EMBEDDING_URL` through `/v1/embeddings`. Ingestion embeds document chunks and the knowledge agent embeds queries against the same vector index. | `Qwen3-Embedding-0.6B-8bit` |
| Reranking | `RERANK_MODEL` enables reranking through `/v1/rerank`. `RERANK_URL` defaults to `EMBEDDING_URL`. The knowledge agent reranks 25 retrieved candidates and keeps the top five.                   | `Qwen3-Reranker-0.6B-mxfp8` |

Set these IDs to the models served by your endpoints. The examples above are commented settings in the repository. [Example environment](../.env.example) · [Knowledge base configuration](configuration.md#knowledge-base-graph-and-imdb) · [Knowledge agent retrieval](../agents/knowledge/src/knowledge-base.ts)
