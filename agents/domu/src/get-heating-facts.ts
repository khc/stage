import { FunctionTool } from "@google/adk";
import type { GraphqlClient } from "@stage/tools/graphql-query";
import { z } from "zod";

import { requestOf } from "./heating-request";
import { netatmoHistorySchema, summariseTemperatureHistory } from "./temperature-history";

const ATTRIBUTE_PREFIXES = [
  "apartment.",
  "building.",
  "climate.",
  "energy.gas.",
  "heating.",
  "sensors.",
] as const;

const EXCLUDED_ATTRIBUTES = new Set(["apartment.interiorStyle"]);

// Locations, live Vaillant settings and Netatmo history are queried as sibling root fields so a
// failing provider (such as Vaillant quota) never drops stored location attributes or Netatmo data,
// and an unlinked Vaillant system still reports its live settings.
const query = `query HeatingFacts($systemId: ID!, $prefixes: [String!]) {
  locations {
    name
    connections { provider externalId }
    attributes(prefixes: $prefixes) { key value }
  }
  vaillant {
    system(id: $systemId) {
      id
      outdoorTemperatureC
      outdoorTemperatureAverage24hC
      systemWaterPressureBar
      energyManagerState
      adaptiveHeatingCurve
      controllerType
      circuits {
        circuitId
        index
        circuitType
        circuitState
        mixerCircuitTypeExternal
        roomTemperatureControlMode
        epsilon
        flowSetpointExcessOffsetC
        setBackModeEnabled
        heatingCurve
        flowMinimumSetpointC
        flowMaximumSetpointC
        heatDemandLimitedByOutsideTemperatureC
        flowSetpointC
        currentFlowTemperatureC
        energyManagerState
      }
      zones {
        index
        name
        associatedCircuitIndex
        zoneBinding
        heatingMode
        currentRoomTemperatureC
        currentRoomHumidityPercent
        desiredSetpointC
        setBackTemperatureC
      }
    }
  }
  netatmo { history { stations { id name modules { name type points { at temperatureC } } } } }
}`;

const attributeSchema = z.object({ key: z.string(), value: z.unknown() });

const locationSchema = z.object({
  name: z.string(),
  connections: z.array(z.object({ provider: z.string(), externalId: z.string() })),
  attributes: z.array(attributeSchema).optional(),
});

const systemSchema = z.object({ id: z.string() }).passthrough();

const answerSchema = z.object({
  locations: z.array(locationSchema).nullable().optional(),
  vaillant: z.object({ system: systemSchema.nullable() }).nullable().optional(),
  netatmo: z.object({ history: netatmoHistorySchema.nullable() }).nullish(),
});

type ParsedLocation = z.infer<typeof locationSchema>;
type ParsedHistory = z.infer<typeof netatmoHistorySchema>;

// Strips provider connection IDs and turns the attribute list into a sorted key-value map.
const shapeLocation = (location: ParsedLocation): Record<string, unknown> => ({
  name: location.name,
  ...(location.attributes !== undefined && {
    attributes: Object.fromEntries(
      location.attributes
        .filter(({ key }) => !EXCLUDED_ATTRIBUTES.has(key))
        .toSorted((a, b) => a.key.localeCompare(b.key))
        .map(({ key, value }) => [key, value]),
    ),
  }),
});

// Keeps only Netatmo stations belonging to the matched location when the account links them
// explicitly or has multiple locations/stations distinguished by location name.
const scopeNetatmoHistory = (
  history: ParsedHistory,
  location: ParsedLocation | undefined,
  locationCount: number,
): ParsedHistory => {
  if (history.stations.length === 0) return history;
  if (!location) return locationCount > 0 ? { stations: [] } : history;

  const netatmoIds = new Set(
    location.connections
      .filter(({ provider }) => provider === "netatmo")
      .map(({ externalId }) => externalId),
  );
  if (netatmoIds.size > 0) {
    return {
      stations: history.stations.filter((station) => station.id && netatmoIds.has(station.id)),
    };
  }

  if (locationCount <= 1 && history.stations.length <= 1) return history;

  const name = location.name.trim().toLowerCase();
  if (!name) return locationCount > 1 ? { stations: [] } : history;

  const matched = history.stations.filter((station) => station.name.toLowerCase().includes(name));
  if (matched.length > 0) return { stations: matched };
  return locationCount > 1 ? { stations: [] } : history;
};

export type GetHeatingFactsResult =
  | {
      location: Record<string, unknown> | null;
      vaillantSystem: Record<string, unknown> | null;
      temperatureHistory: ReturnType<typeof summariseTemperatureHistory>;
      errors?: { message: string; code?: string }[];
    }
  | { error: string; retryAfter?: string };

// The stored building facts of the location connected to the Vaillant system (null when none is),
// the system's live typed Vaillant settings (null when unavailable), and the Netatmo temperatures
// of the last 24 hours (empty when Netatmo is not connected).
export const getHeatingFacts = async (
  client: GraphqlClient,
  systemId: string,
): Promise<GetHeatingFactsResult> => {
  const result = await client(query, { systemId, prefixes: [...ATTRIBUTE_PREFIXES] });
  if (result.error)
    return { error: result.error, ...(result.retryAfter && { retryAfter: result.retryAfter }) };

  const answer = answerSchema.safeParse(result.data);
  // Provider errors with no data are an answer (facts unknown, errors passed on); an answer of another
  // shape is domu having changed, which must not look like facts that are unknown.
  if (
    (!answer.success ||
      (answer.data.locations == null && answer.data.vaillant == null && !answer.data.netatmo)) &&
    !result.errors?.length
  )
    return { error: "heating_facts_unavailable" };

  const locations = answer.success ? (answer.data.locations ?? []) : [];
  const location = locations.find(({ connections }) =>
    connections.some(
      ({ provider, externalId }) => provider === "vaillant" && externalId === systemId,
    ),
  );
  const vaillantSystem = answer.success ? (answer.data.vaillant?.system ?? null) : null;
  const rawHistory = (answer.success && answer.data.netatmo?.history) || { stations: [] };
  const scopedHistory = scopeNetatmoHistory(rawHistory, location, locations.length);

  return {
    location: location ? shapeLocation(location) : null,
    vaillantSystem,
    temperatureHistory: summariseTemperatureHistory(scopedHistory),
    ...(result.errors && { errors: result.errors }),
  };
};

export const createGetHeatingFactsTool = (client: GraphqlClient) =>
  new FunctionTool({
    name: "get_heating_facts",
    description:
      "Reads all heating-relevant building, apartment, climate, sensor and gas-meter attributes stored for the location of the message's Vaillant system, its live typed Vaillant settings and control modes (roomTemperatureControlMode, heatingMode, adaptiveHeatingCurve, controllerType, 24h outdoor average), and a 24-hour temperature summary of the location's Netatmo modules. Takes no arguments: it uses the system ID of the message. Read-only; a null location means nothing is stored, a null vaillantSystem means live settings were unavailable, and an empty temperatureHistory means Netatmo has no data.",
    execute: async (_args, context) => {
      const request = requestOf(context);
      return request
        ? getHeatingFacts(client, request.systemId)
        : { error: "heating_request_invalid" };
    },
  });
