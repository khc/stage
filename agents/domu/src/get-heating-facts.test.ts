import { expect, test } from "bun:test";

import type { GraphqlClient } from "@stage/tools/graphql-query";

import { createGetHeatingFactsTool, getHeatingFacts } from "./get-heating-facts";

// The facts of a read that succeeded; an error result fails the test.
const factsOf = async (graphql: GraphqlClient) => {
  const result = await getHeatingFacts(graphql, "sys-1");
  if ("error" in result) throw new Error(result.error);
  return result;
};

const location = (name: string, connections: { provider: string; externalId: string }[]) => ({
  name,
  connections,
  buildingStandard: "unrenovated",
});
const home = location("Home", [{ provider: "vaillant", externalId: "sys-1" }]);
const other = location("Other", [{ provider: "vaillant", externalId: "sys-2" }]);
const client =
  (data: unknown, queries: string[] = []): GraphqlClient =>
  async (query) => (queries.push(query), { data });

const history = {
  stations: [
    {
      name: "Bema 1",
      modules: [
        {
          name: "Living",
          type: "NAMain",
          points: [{ at: "2026-10-29T10:00:00.000Z", temperatureC: 20 }],
        },
      ],
    },
  ],
};

test("returns the location connected to the Vaillant system, from one fixed query", async () => {
  const queries: string[] = [];

  const result = await factsOf(client({ locations: [other, home] }, queries));

  expect(result).toMatchObject({ location: home, temperatureHistory: [] });
  expect(queries).toHaveLength(1);
  expect(queries[0]).toContain('attribute(key: "heating.designFlowTemperature")');
  expect(queries[0]).toContain("netatmo { history");
});

test("summarises the Netatmo history of the last 24 hours", async () => {
  const result = await factsOf(client({ locations: [home], netatmo: { history } }));

  expect(result.temperatureHistory).toEqual([
    expect.objectContaining({ module: "Living", location: "indoor", latestC: 20 }),
  ]);
});

test("has no temperature history when Netatmo is not connected", async () => {
  expect(
    (await factsOf(client({ locations: [home], netatmo: { history: null } }))).temperatureHistory,
  ).toEqual([]);
  expect((await factsOf(client({ locations: [home] }))).temperatureHistory).toEqual([]);
});

test("is null when no location is connected to the system", async () => {
  expect((await factsOf(client({ locations: [other] }))).location).toBeNull();
});

test("an answer that no longer has the expected shape is an error, not unknown facts", async () => {
  expect(await getHeatingFacts(client({ surprise: true }), "sys-1")).toEqual({
    error: "heating_facts_unavailable",
  });
  expect(await getHeatingFacts(client(undefined), "sys-1")).toEqual({
    error: "heating_facts_unavailable",
  });
});

test("a failed provider read with errors stays unknown facts plus those errors", async () => {
  const errors = [{ message: "Not connected", code: "NOT_CONNECTED" }];

  expect(await getHeatingFacts(async () => ({ data: null, errors }), "sys-1")).toMatchObject({
    location: null,
    errors,
  });
});

test("passes on the provider errors and the client error", async () => {
  const errors = [{ message: "Not connected", code: "NOT_CONNECTED" }];

  expect(
    await getHeatingFacts(async () => ({ data: { locations: [home] }, errors }), "sys-1"),
  ).toMatchObject({ location: home, errors });
  expect(
    await getHeatingFacts(
      async () => ({ error: "graphql_rate_limited", retryAfter: "60" }),
      "sys-1",
    ),
  ).toEqual({ error: "graphql_rate_limited", retryAfter: "60" });
});

test("is a read-only tool over the client", () => {
  expect(createGetHeatingFactsTool(client({ locations: [] })).name).toBe("get_heating_facts");
});
