import { FunctionTool } from "@google/adk";
import type { GraphqlClient } from "@stage/tools/graphql-query";
import { z } from "zod";

import { requestOf } from "./heating-request";
import { netatmoHistorySchema, summariseTemperatureHistory } from "./temperature-history";

// What domu stores of a location for the analysis: its building facts next to the live settings of its
// Vaillant system, then the Netatmo stations' last 24 hours, hourly (indoor and outdoor modules alike).
const query = `{
  locations {
    connections { provider externalId }
    name
    buildingStandard: attribute(key: "heating.buildingStandard")
    designOutdoorTemperature: attribute(key: "heating.designOutdoorTemperature")
    designFlowTemperature: attribute(key: "heating.designFlowTemperature")
    designFlowTemperatureMin: attribute(key: "heating.designFlowTemperatureRange.min")
    designFlowTemperatureMax: attribute(key: "heating.designFlowTemperatureRange.max")
    heatSourceManufacturer: attribute(key: "heating.heatSource.manufacturer")
    heatSourceModel: attribute(key: "heating.heatSource.model")
    heatSourceTechnology: attribute(key: "heating.heatSource.technology")
    heatSourceFuel: attribute(key: "heating.heatSource.fuel")
    emitterType: attribute(key: "heating.distribution.type")
    radiatorTypes: attribute(key: "heating.distribution.radiatorTypes")
    thermalMass: attribute(key: "building.construction.thermalMass")
    vaillantSystem {
      id
      outdoorTemperatureC
      circuits {
        index
        heatingCurve
        flowMinimumSetpointC
        flowMaximumSetpointC
        heatDemandLimitedByOutsideTemperatureC
        flowSetpointC
        currentFlowTemperatureC
      }
      zones { index name associatedCircuitIndex currentRoomTemperatureC desiredSetpointC }
    }
  }
  netatmo { history { stations { name modules { name type points { at temperatureC } } } } }
}`;

const locationSchema = z
  .object({
    connections: z.array(z.object({ provider: z.string(), externalId: z.string() })),
  })
  .passthrough();

const answerSchema = z.object({
  locations: z.array(locationSchema),
  netatmo: z.object({ history: netatmoHistorySchema.nullable() }).nullish(),
});

export type GetHeatingFactsResult =
  | {
      location: Record<string, unknown> | null;
      temperatureHistory: ReturnType<typeof summariseTemperatureHistory>;
      errors?: { message: string; code?: string }[];
    }
  | { error: string; retryAfter?: string };

// The stored building facts and current heating settings of the location connected to the Vaillant
// system (null when none is), and the Netatmo temperatures of the last 24 hours (empty when Netatmo is
// not connected).
export const getHeatingFacts = async (
  client: GraphqlClient,
  systemId: string,
): Promise<GetHeatingFactsResult> => {
  const result = await client(query);
  if (result.error)
    return { error: result.error, ...(result.retryAfter && { retryAfter: result.retryAfter }) };

  const answer = answerSchema.safeParse(result.data);
  // Provider errors with no data are an answer (facts unknown, errors passed on); an answer of another
  // shape is domu having changed, which must not look like facts that are unknown.
  if (!answer.success && !result.errors?.length) return { error: "heating_facts_unavailable" };
  const location = answer.success
    ? answer.data.locations.find(({ connections }) =>
        connections.some(
          ({ provider, externalId }) => provider === "vaillant" && externalId === systemId,
        ),
      )
    : undefined;
  return {
    location: location ?? null,
    temperatureHistory: summariseTemperatureHistory(
      (answer.success && answer.data.netatmo?.history) || { stations: [] },
    ),
    ...(result.errors && { errors: result.errors }),
  };
};

export const createGetHeatingFactsTool = (client: GraphqlClient) =>
  new FunctionTool({
    name: "get_heating_facts",
    description:
      "Reads the building facts stored for the location of the message's Vaillant system (standard, design temperatures, heat source, emitters, thermal mass) next to its current heating settings, and a summary of the indoor and outdoor temperatures Netatmo measured over the last 24 hours (uncalibrated; the outdoor module can read high in sun). Takes no arguments: it uses the system ID of the message. Read-only; a null location means nothing is stored and an empty temperatureHistory means Netatmo has no data, so those facts stay unknown.",
    execute: async (_args, context) => {
      const request = requestOf(context);
      return request
        ? getHeatingFacts(client, request.systemId)
        : { error: "heating_request_invalid" };
    },
  });
