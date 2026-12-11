import { FunctionTool } from "@google/adk";
import { z } from "zod";

const maxResponseLength = 100_000;
const argsSchema = z.object({
  query: z.string().trim().min(1).max(10_000).describe("A GraphQL query document."),
  variables: z.record(z.string(), z.unknown()).optional().describe("Variables for the query."),
});
const endpointSchema = z.url({ protocol: /^https?$/ });
const responseSchema = z.object({
  data: z.unknown().optional(),
  errors: z.array(z.object({ message: z.string() })).optional(),
});

// Strings and comments are removed first so a keyword inside them neither blocks nor hides a write.
const stripLiterals = (document: string) =>
  document
    .replace(/"""[\s\S]*?"""/g, "")
    .replace(/"(?:[^"\\\n]|\\.)*"/g, "")
    .replace(/#.*$/gm, "");
const isReadOnly = (document: string) => !/\b(mutation|subscription)\b/.test(stripLiterals(document));

export type GraphqlQueryToolDeps = {
  getEndpoint: () => string | undefined;
  getHeaders?: () => Record<string, string> | undefined;
  fetchGraphql?: (url: string, init: RequestInit) => Promise<Response>;
};

export const createGraphqlQueryTool = ({
  getEndpoint,
  getHeaders = () => undefined,
  fetchGraphql = fetch,
}: GraphqlQueryToolDeps) =>
  new FunctionTool({
    name: "graphql_query",
    description:
      "Runs a read-only GraphQL query against the configured endpoint and returns its data or errors. Mutations and subscriptions are rejected.",
    parameters: argsSchema,
    execute: async ({ query, variables }) => {
      if (!isReadOnly(query)) return { error: "graphql_query_only" };

      const endpoint = endpointSchema.safeParse(getEndpoint()?.trim());
      if (!endpoint.success) return { error: "graphql_not_configured" };

      try {
        const response = await fetchGraphql(endpoint.data, {
          method: "POST",
          headers: { ...getHeaders(), "content-type": "application/json" },
          body: JSON.stringify({ query, variables }),
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) return { error: "graphql_unavailable" };

        const text = await response.text();
        if (text.length > maxResponseLength) return { error: "graphql_response_too_large" };

        const payload = responseSchema.safeParse(JSON.parse(text));
        if (!payload.success) return { error: "graphql_unavailable" };

        const { data, errors } = payload.data;
        return errors?.length ? { data, errors: errors.map(({ message }) => message) } : { data };
      } catch {
        return { error: "graphql_unavailable" };
      }
    },
  });
