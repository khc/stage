import { expect, test } from "bun:test";

import type { Context } from "@google/adk";

import {
  createGraphqlSchemaTool,
  describeSchema,
  type Introspection,
  type TypeRef,
} from "./graphql-schema";

const toolContext = {} as Context;
const named = (name: string, kind = "OBJECT"): TypeRef => ({ kind, name, ofType: null });
const nonNull = (type: TypeRef): TypeRef => ({ kind: "NON_NULL", name: null, ofType: type });
const list = (type: TypeRef): TypeRef => ({ kind: "LIST", name: null, ofType: type });

const introspection: Introspection = {
  __schema: {
    queryType: { name: "Query" },
    types: [
      {
        kind: "OBJECT",
        name: "Query",
        fields: [
          {
            name: "readings",
            description: "Latest readings.\nSecond line.",
            args: [{ name: "limit", type: named("Int", "SCALAR") }],
            type: nonNull(list(nonNull(named("Reading")))),
          },
        ],
      },
      {
        kind: "OBJECT",
        name: "Reading",
        fields: [
          { name: "at", args: [], type: nonNull(named("DateTime", "SCALAR")) },
          { name: "unit", args: [], type: named("Unit", "ENUM") },
        ],
      },
      { kind: "ENUM", name: "Unit", enumValues: [{ name: "CELSIUS" }, { name: "PERCENT" }] },
      { kind: "SCALAR", name: "DateTime" },
      { kind: "SCALAR", name: "String" },
      { kind: "OBJECT", name: "__Type", fields: [] },
    ],
  },
};

test("describes the whole schema as compact SDL without built-ins", () => {
  expect(describeSchema(introspection)).toEqual({
    schema: [
      "type Query {\n  # Latest readings.\n  readings(limit: Int): [Reading!]!\n}",
      "type Reading {\n  at: DateTime!\n  unit: Unit\n}",
      "enum Unit {\n  CELSIUS\n  PERCENT\n}",
      "scalar DateTime",
    ].join("\n\n"),
  });
});

test("describes only the requested types and names the unknown ones", () => {
  expect(describeSchema(introspection, ["Unit", "Nope"])).toEqual({
    schema: "enum Unit {\n  CELSIUS\n  PERCENT\n}",
    unknown: ["Nope"],
  });
});

test("answers a large schema with its root type and the other type names", () => {
  const fields = Array.from({ length: 2000 }, (_, i) => ({
    name: `field${i}`,
    args: [],
    type: named("String", "SCALAR"),
  }));
  const large: Introspection = {
    __schema: {
      queryType: { name: "Query" },
      types: [
        { kind: "OBJECT", name: "Query", fields: [{ name: "a", args: [], type: named("Big") }] },
        { kind: "OBJECT", name: "Big", fields },
      ],
    },
  };
  expect(describeSchema(large)).toEqual({
    schema: "type Query {\n  a: Big\n}",
    otherTypes: ["Big"],
    truncated: true,
  });
});

test("the tool introspects the endpoint and returns the requested types", async () => {
  let body: { query: string } | undefined;
  const tool = createGraphqlSchemaTool({
    getEndpoint: () => "https://api.example.com/graphql",
    fetchGraphql: async (_url, init) => {
      body = JSON.parse(String(init.body));
      return Response.json({ data: introspection });
    },
  });

  expect(await tool.runAsync({ args: { types: ["Reading"] }, toolContext })).toEqual({
    schema: "type Reading {\n  at: DateTime!\n  unit: Unit\n}",
  });
  expect(body?.query).toContain("__schema");
});

test("the tool passes on a failed introspection", async () => {
  const tool = createGraphqlSchemaTool({
    getEndpoint: () => "https://api.example.com/graphql",
    fetchGraphql: async () => new Response("", { status: 403 }),
  });
  expect(await tool.runAsync({ args: {}, toolContext })).toEqual({ error: "graphql_unauthorized" });
});

test("the tool answers a malformed introspection with the server's errors, else with an error code", async () => {
  const answer = (body: object) =>
    createGraphqlSchemaTool({
      getEndpoint: () => "https://api.example.com/graphql",
      fetchGraphql: async () => Response.json(body),
    }).runAsync({ args: {}, toolContext });

  expect(
    await answer({ data: { __schema: null }, errors: [{ message: "depth limit exceeded" }] }),
  ).toEqual({ data: { __schema: null }, errors: [{ message: "depth limit exceeded" }] });
  expect(await answer({ data: { __schema: { types: [] } } })).toEqual({
    error: "graphql_unavailable",
  });
});

test("describes interfaces, input objects and unions", () => {
  const full: Introspection = {
    __schema: {
      queryType: { name: "Query" },
      types: [
        {
          kind: "INTERFACE",
          name: "Node",
          fields: [{ name: "id", type: nonNull(named("ID", "SCALAR")) }],
        },
        {
          kind: "INPUT_OBJECT",
          name: "Filter",
          inputFields: [{ name: "limit", type: named("Int", "SCALAR") }],
        },
        { kind: "UNION", name: "Hit", possibleTypes: [{ name: "A" }, { name: "B" }] },
      ],
    },
  };
  expect(describeSchema(full).schema).toBe(
    "interface Node {\n  id: ID!\n}\n\ninput Filter {\n  limit: Int\n}\n\nunion Hit = A | B",
  );
});
