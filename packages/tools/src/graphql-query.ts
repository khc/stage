import { FunctionTool } from "@google/adk";
import { z } from "zod";

const defaultMaxResponseLength = 100_000;
const argsSchema = z.object({
  query: z.string().trim().min(1).max(10_000).describe("A GraphQL query document."),
  variables: z.record(z.string(), z.unknown()).optional().describe("Variables for the query."),
});
const endpointSchema = z.url({ protocol: /^https?$/ });
const responseSchema = z.object({
  data: z.unknown().optional(),
  errors: z
    .array(
      z.object({
        message: z.string(),
        extensions: z.object({ code: z.string().optional().catch(undefined) }).nullish(),
      }),
    )
    .optional(),
});

// Strings and comments are removed first so a keyword inside them neither blocks nor hides a write.
const stripLiterals = (document: string) =>
  document
    .replace(/"""[\s\S]*?"""/g, "")
    .replace(/"(?:[^"\\\n]|\\.)*"/g, "")
    .replace(/#.*$/gm, "");
const isReadOnly = (document: string) =>
  !/\b(mutation|subscription)\b/.test(stripLiterals(document));

export type GraphqlQueryToolDeps = {
  getEndpoint: () => string | undefined;
  getHeaders?: () => Record<string, string> | undefined;
  fetchGraphql?: (url: string, init: RequestInit) => Promise<Response>;
  maxResponseLength?: number;
};

export type GraphqlResult = {
  data?: unknown;
  errors?: { message: string; code?: string }[];
  error?: string;
  retryAfter?: string;
};

export type GraphqlClient = (
  query: string,
  variables?: Record<string, unknown>,
) => Promise<GraphqlResult>;

export const createGraphqlClient = ({
  getEndpoint,
  getHeaders = () => undefined,
  fetchGraphql = fetch,
  maxResponseLength = defaultMaxResponseLength,
}: GraphqlQueryToolDeps): GraphqlClient => {
  return async (query, variables) => {
    if (!isReadOnly(query)) return { error: "graphql_query_only" };

    const endpoint = endpointSchema.safeParse(getEndpoint()?.trim());
    if (!endpoint.success) return { error: "graphql_not_configured" };

    try {
      const response = await fetchGraphql(endpoint.data, {
        method: "POST",
        headers: { ...getHeaders(), "content-type": "application/json" },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(30_000),
      });
      if (response.status === 401 || response.status === 403)
        return { error: "graphql_unauthorized" };
      if (response.status === 429)
        return {
          error: "graphql_rate_limited",
          retryAfter: response.headers.get("retry-after") ?? undefined,
        };

      const text = await response.text();
      if (text.length > maxResponseLength) return { error: "graphql_response_too_large" };

      const payload = responseSchema.safeParse(JSON.parse(text));
      if (!payload.success) return { error: "graphql_unavailable" };

      // A rejected document (400) answers with `errors` the model can act on; any other failure carries none.
      const { data, errors } = payload.data;
      if (!errors?.length) return response.ok ? { data } : { error: "graphql_unavailable" };
      return {
        data,
        errors: errors.map(({ message, extensions }) => ({ message, code: extensions?.code })),
      };
    } catch {
      return { error: "graphql_unavailable" };
    }
  };
};

export const createGraphqlQueryTool = (deps: GraphqlQueryToolDeps) => {
  const client = createGraphqlClient(deps);
  return new FunctionTool({
    name: "graphql_query",
    description:
      "Runs a read-only GraphQL query against the configured endpoint and returns its data or errors. Mutations and subscriptions are rejected. Learn the fields from graphql_schema first; never guess one.",
    parameters: argsSchema,
    execute: ({ query, variables }) => client(query, variables),
  });
};
