import { expect, test } from "bun:test";

import type { GraphqlClient } from "@stage/tools/graphql-query";

import { createGetHeatingFactsTool, getHeatingFacts } from "./get-heating-facts";

// The facts of a read that succeeded; an error result fails the test.
const factsOf = async (graphql: GraphqlClient) => {
  const result = await getHeatingFacts(graphql, "sys-1");
  if ("error" in result) throw new Error(result.error);
  return result;
};

const location = (
  name: string,
  connections: { provider: string; externalId: string }[] = [
    { provider: "vaillant", externalId: "sys-1" },
  ],
) => ({
  name,
  connections,
  attributes: [
    { key: "heating.buildingStandard", value: "partly-renovated" },
    { key: "heating.control.roomSensor.hasExternalWalls", value: false },
    { key: "apartment.areaM2", value: 170 },
    { key: "apartment.interiorStyle", value: "mid_century_modern" },
  ],
});

const home = location("Bema 1");
const other = location("Other", [{ provider: "vaillant", externalId: "sys-2" }]);

const vaillantSystem = {
  id: "sys-1",
  outdoorTemperatureC: 0.8,
  outdoorTemperatureAverage24hC: 1.36,
  systemWaterPressureBar: 1.1,
  energyManagerState: "HEATING",
  adaptiveHeatingCurve: false,
  controllerType: "VRC720",
  circuits: [
    {
      circuitId: "sys-1:0",
      index: 0,
      circuitType: "DIRECT_HEATING_CIRCUIT",
      circuitState: "HEATING",
      roomTemperatureControlMode: "SWITCH_ON",
      epsilon: 2,
      flowSetpointExcessOffsetC: 0,
      heatingCurve: 0.9,
    },
  ],
  zones: [{ index: 0, name: "Strefa 1", heatingMode: "MANUAL", desiredSetpointC: 19 }],
};

const client =
  (
    data: unknown,
    calls: { query: string; variables?: Record<string, unknown> }[] = [],
  ): GraphqlClient =>
  async (query, variables) => (calls.push({ query, variables }), { data });

const station = (id: string, name: string, temperatureC = 20) => ({
  id,
  name,
  modules: [
    {
      name: "Living",
      type: "NAMain",
      points: [{ at: "2026-10-29T10:00:00.000Z", temperatureC }],
    },
  ],
});
const history = { stations: [station("st-1", "Bema 1 (Korytarz WS)")] };

test("queries typed Vaillant fields and prefixed location attributes without connections", async () => {
  const calls: { query: string; variables?: Record<string, unknown> }[] = [];

  const result = await factsOf(
    client({ locations: [other, home], vaillant: { system: vaillantSystem } }, calls),
  );

  expect(result).toEqual({
    location: {
      name: "Bema 1",
      attributes: {
        "apartment.areaM2": 170,
        "heating.buildingStandard": "partly-renovated",
        "heating.control.roomSensor.hasExternalWalls": false,
      },
    },
    vaillantSystem,
    temperatureHistory: [],
  });
  expect(calls).toHaveLength(1);
  expect(calls[0]?.variables).toEqual({
    systemId: "sys-1",
    prefixes: ["apartment.", "building.", "climate.", "energy.gas.", "heating.", "sensors."],
  });
  expect(calls[0]?.query).toContain("attributes(prefixes: $prefixes)");
  expect(calls[0]?.query).not.toContain("configuration");
});

test("keeps live Vaillant settings even when no location is connected to the system", async () => {
  const result = await factsOf(
    client({ locations: [other], vaillant: { system: vaillantSystem } }),
  );

  expect(result.location).toBeNull();
  expect(result.vaillantSystem).toEqual(vaillantSystem);
});

test("keeps stored location attributes and Netatmo history when Vaillant fails", async () => {
  const errors = [{ message: "Quota", code: "QUOTA" }];

  const result = await getHeatingFacts(
    async () => ({
      data: { locations: [home], vaillant: null, netatmo: { history } },
      errors,
    }),
    "sys-1",
  );

  expect(result).toEqual({
    location: {
      name: "Bema 1",
      attributes: {
        "apartment.areaM2": 170,
        "heating.buildingStandard": "partly-renovated",
        "heating.control.roomSensor.hasExternalWalls": false,
      },
    },
    vaillantSystem: null,
    temperatureHistory: [expect.objectContaining({ station: "Bema 1 (Korytarz WS)", latestC: 20 })],
    errors,
  });
});

test("summarises the Netatmo history of the matched location", async () => {
  const result = await factsOf(
    client({ locations: [home], vaillant: { system: vaillantSystem }, netatmo: { history } }),
  );

  expect(result.temperatureHistory).toEqual([
    expect.objectContaining({ module: "Living", location: "indoor", latestC: 20 }),
  ]);
});

test("scopes Netatmo history to linked station IDs or location name in multi-location accounts", async () => {
  const multiHistory = {
    stations: [station("st-1", "Bema 1 (Korytarz WS)", 19), station("st-2", "Cabin", 12)],
  };

  const byName = await factsOf(
    client({
      locations: [other, home],
      vaillant: { system: vaillantSystem },
      netatmo: { history: multiHistory },
    }),
  );
  expect(byName.temperatureHistory).toHaveLength(1);
  expect(byName.temperatureHistory[0]).toMatchObject({
    station: "Bema 1 (Korytarz WS)",
    latestC: 19,
  });

  const linked = location("House", [
    { provider: "vaillant", externalId: "sys-1" },
    { provider: "netatmo", externalId: "st-2" },
  ]);
  const byConnection = await factsOf(
    client({
      locations: [other, linked],
      vaillant: { system: vaillantSystem },
      netatmo: { history: multiHistory },
    }),
  );
  expect(byConnection.temperatureHistory).toHaveLength(1);
  expect(byConnection.temperatureHistory[0]).toMatchObject({ station: "Cabin", latestC: 12 });
});

test("drops Netatmo history when no location matches in a populated account", async () => {
  const result = await factsOf(
    client({
      locations: [other],
      vaillant: { system: vaillantSystem },
      netatmo: { history },
    }),
  );

  expect(result.location).toBeNull();
  expect(result.temperatureHistory).toEqual([]);
});

test("has no temperature history when Netatmo is not connected", async () => {
  expect(
    (await factsOf(client({ locations: [home], netatmo: { history: null } }))).temperatureHistory,
  ).toEqual([]);
  expect((await factsOf(client({ locations: [home] }))).temperatureHistory).toEqual([]);
});

test("an answer that no longer has the expected shape is an error, not unknown facts", async () => {
  expect(await getHeatingFacts(client({ surprise: true }), "sys-1")).toEqual({
    error: "heating_facts_unavailable",
  });
  expect(await getHeatingFacts(client(undefined), "sys-1")).toEqual({
    error: "heating_facts_unavailable",
  });
});

test("a failed provider read with errors stays unknown facts plus those errors and keeps valid Netatmo history", async () => {
  const errors = [{ message: "Not connected", code: "NOT_CONNECTED" }];

  expect(await getHeatingFacts(async () => ({ data: null, errors }), "sys-1")).toMatchObject({
    location: null,
    vaillantSystem: null,
    errors,
  });
  expect(
    await getHeatingFacts(
      async () => ({ data: { locations: null, vaillant: null, netatmo: { history } }, errors }),
      "sys-1",
    ),
  ).toMatchObject({
    location: null,
    vaillantSystem: null,
    temperatureHistory: [expect.objectContaining({ station: "Bema 1 (Korytarz WS)" })],
    errors,
  });
});

test("passes on the provider errors and the client error", async () => {
  const errors = [{ message: "Not connected", code: "NOT_CONNECTED" }];

  expect(
    await getHeatingFacts(
      async () => ({ data: { locations: [home], vaillant: { system: vaillantSystem } }, errors }),
      "sys-1",
    ),
  ).toMatchObject({ location: expect.objectContaining({ name: "Bema 1" }), errors });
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
