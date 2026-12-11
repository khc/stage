import { expect, test } from "bun:test";

import type { Context } from "@google/adk";

import { createGraphqlClient, createGraphqlQueryTool } from "./graphql-query";

const toolContext = {} as Context;
const query = "query ($id: ID!) { item(id: $id) { name } }";

test("posts the query and variables with the configured headers", async () => {
  let request: Request | undefined;
  const tool = createGraphqlQueryTool({
    getEndpoint: () => " https://api.example.com/graphql ",
    getHeaders: () => ({ authorization: "Bearer token" }),
    fetchGraphql: async (url, init) => {
      request = new Request(url, init);
      return Response.json({ data: { item: { name: "Widget" } } });
    },
  });

  expect(
    await tool.runAsync({
      args: { query, variables: { id: "1" } },
      toolContext,
    }),
  ).toEqual({
    data: { item: { name: "Widget" } },
  });
  expect(request?.url).toBe("https://api.example.com/graphql");
  expect(request?.method).toBe("POST");
  expect(request?.headers.get("authorization")).toBe("Bearer token");
  expect(request?.headers.get("content-type")).toBe("application/json");
  expect(await request?.json()).toEqual({ query, variables: { id: "1" } });
});

test("returns error messages next to partial data", async () => {
  const tool = createGraphqlQueryTool({
    getEndpoint: () => "https://api.example.com/graphql",
    fetchGraphql: async () =>
      Response.json({
        data: { item: null },
        errors: [
          {
            message: "not found",
            path: ["item"],
            extensions: { code: "NOT_FOUND" },
          },
        ],
      }),
  });

  expect(await tool.runAsync({ args: { query }, toolContext })).toEqual({
    data: { item: null },
    errors: [{ message: "not found", code: "NOT_FOUND" }],
  });
});

test("passes on the errors of a rejected document", async () => {
  const tool = createGraphqlQueryTool({
    getEndpoint: () => "https://api.example.com/graphql",
    fetchGraphql: async () =>
      Response.json({ errors: [{ message: "Cannot query field x" }] }, { status: 400 }),
  });

  expect(await tool.runAsync({ args: { query }, toolContext })).toEqual({
    errors: [{ message: "Cannot query field x" }],
  });
});

test.each([401, 403])("reports an unauthorized session for status %d", async (status) => {
  const tool = createGraphqlQueryTool({
    getEndpoint: () => "https://api.example.com/graphql",
    fetchGraphql: async () => Response.json({ error: "Not signed in." }, { status }),
  });

  expect(await tool.runAsync({ args: { query }, toolContext })).toEqual({
    error: "graphql_unauthorized",
  });
});

test("reports a rate limit with its retry delay", async () => {
  const tool = createGraphqlQueryTool({
    getEndpoint: () => "https://api.example.com/graphql",
    fetchGraphql: async () =>
      Response.json(
        { error: "Too many requests." },
        { status: 429, headers: { "retry-after": "60" } },
      ),
  });

  expect(await tool.runAsync({ args: { query }, toolContext })).toEqual({
    error: "graphql_rate_limited",
    retryAfter: "60",
  });
});

test.each([
  "mutation { deleteItem(id: 1) { id } }",
  "subscription { itemChanged { id } }",
  "# note\nquery { a }\nmutation { b }",
])("rejects a document that is not read-only %#", async (document) => {
  const tool = createGraphqlQueryTool({
    getEndpoint: () => "https://api.example.com/graphql",
    fetchGraphql: async () => expect.unreachable("the endpoint must not be contacted"),
  });

  expect(await tool.runAsync({ args: { query: document }, toolContext })).toEqual({
    error: "graphql_query_only",
  });
});

test("allows the word mutation inside strings and comments", async () => {
  const tool = createGraphqlQueryTool({
    getEndpoint: () => "https://api.example.com/graphql",
    fetchGraphql: async () => Response.json({ data: {} }),
  });

  expect(
    await tool.runAsync({
      args: { query: '# mutation\nquery { search(text: "mutation") { id } }' },
      toolContext,
    }),
  ).toEqual({ data: {} });
});

test.each([undefined, "  ", "ftp://example.com", "not a url"])(
  "does not run without a valid endpoint %#",
  async (endpoint) => {
    const tool = createGraphqlQueryTool({
      getEndpoint: () => endpoint,
      fetchGraphql: async () => expect.unreachable("the endpoint must not be contacted"),
    });

    expect(await tool.runAsync({ args: { query }, toolContext })).toEqual({
      error: "graphql_not_configured",
    });
  },
);

test("rejects an oversized response", async () => {
  const tool = createGraphqlQueryTool({
    getEndpoint: () => "https://api.example.com/graphql",
    fetchGraphql: async () => Response.json({ data: "a".repeat(100_001) }),
  });

  expect(await tool.runAsync({ args: { query }, toolContext })).toEqual({
    error: "graphql_response_too_large",
  });
});

test.each([
  ["non-success status", () => new Response("details", { status: 500 })],
  ["timeout status", () => Response.json({ error: "too long" }, { status: 504 })],
  ["invalid JSON", () => new Response("not JSON")],
  ["malformed payload", () => Response.json({ errors: "boom" })],
])("returns a safe error for %s", async (_case, response) => {
  const tool = createGraphqlQueryTool({
    getEndpoint: () => "https://api.example.com/graphql",
    fetchGraphql: async () => response(),
  });

  expect(await tool.runAsync({ args: { query }, toolContext })).toEqual({
    error: "graphql_unavailable",
  });
});

test("returns a safe error for an interrupted request", async () => {
  const tool = createGraphqlQueryTool({
    getEndpoint: () => "https://api.example.com/graphql",
    fetchGraphql: async () => {
      throw new TypeError("network failure");
    },
  });

  expect(await tool.runAsync({ args: { query }, toolContext })).toEqual({
    error: "graphql_unavailable",
  });
});

test("the client runs a query without a model: variables sent, result returned, writes refused", async () => {
  let body: unknown;
  const client = createGraphqlClient({
    getEndpoint: () => "https://api.example.com/graphql",
    fetchGraphql: async (url, init) => {
      body = await new Request(url, init).json();
      return Response.json({ data: { ok: true } });
    },
  });

  expect(await client(query, { id: "1" })).toEqual({ data: { ok: true } });
  expect(body).toEqual({ query, variables: { id: "1" } });
  expect(await client("mutation { x }")).toEqual({ error: "graphql_query_only" });
});
