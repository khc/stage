import type { GraphqlClient } from "@stage/tools/graphql-query";
import { z } from "zod";

import type {
  AssessmentStatus,
  HeatingAnalysisRequest,
  HeatingPerformanceAnalysis,
  PerformanceCandidate,
} from "./schemas";

const query = `query HeatingPerformance($systemId: ID!, $language: AnalystLanguage) {
  vaillant {
    system(id: $systemId) {
      id
      heatingPerformance(language: $language) {
        algorithmVersion
        windowFrom
        windowTo
        circuits {
          circuitId
          status
          metrics {
            sampleCount
            windowHours
            outdoorMinC
            outdoorMaxC
            outdoorSpreadC
            heatingActiveFraction
            settingsStable
            roomErrorMeanC
            roomErrorMedianC
            withinComfortBandFraction
            flowTrackingErrorMeanC
            clampingFraction
            weatherSensitivityCPerC
            rooms {
              room
              source
              sampleCount
              meanErrorC
              medianErrorC
              minErrorC
              maxErrorC
              withinComfortBandFraction
            }
            gasConsumption {
              readingCount
              spanDays
              totalM3
              m3PerDay
              m3PerHeatingDegreeDay
            }
          }
          observations
          missingData
          eligibleCandidate {
            parameter
            direction
            rationale
            observationPlan
          }
        }
      }
    }
  }
}`;

const answerSchema = z.object({
  vaillant: z
    .object({
      system: z
        .object({
          id: z.string(),
          heatingPerformance: z
            .object({
              algorithmVersion: z.string(),
              windowFrom: z.string().nullable(),
              windowTo: z.string().nullable(),
              circuits: z.array(
                z.object({
                  circuitId: z.string(),
                  status: z.enum(["OK", "NEEDS_ATTENTION", "INSUFFICIENT_DATA", "NOT_EVALUATED"]),
                  metrics: z.object({
                    sampleCount: z.number().int(),
                    windowHours: z.number(),
                    outdoorMinC: z.number().nullable(),
                    outdoorMaxC: z.number().nullable(),
                    outdoorSpreadC: z.number().nullable(),
                    heatingActiveFraction: z.number().nullable(),
                    settingsStable: z.boolean(),
                    roomErrorMeanC: z.number().nullable(),
                    roomErrorMedianC: z.number().nullable(),
                    withinComfortBandFraction: z.number().nullable(),
                    flowTrackingErrorMeanC: z.number().nullable(),
                    clampingFraction: z.number().nullable(),
                    weatherSensitivityCPerC: z.number().nullable(),
                    rooms: z.array(
                      z.object({
                        room: z.string(),
                        source: z.enum(["VAILLANT", "NETATMO"]),
                        sampleCount: z.number().int(),
                        meanErrorC: z.number(),
                        medianErrorC: z.number(),
                        minErrorC: z.number(),
                        maxErrorC: z.number(),
                        withinComfortBandFraction: z.number(),
                      }),
                    ),
                    gasConsumption: z
                      .object({
                        readingCount: z.number().int(),
                        spanDays: z.number(),
                        totalM3: z.number(),
                        m3PerDay: z.number(),
                        m3PerHeatingDegreeDay: z.number().nullable(),
                      })
                      .nullable(),
                  }),
                  observations: z.array(z.string()),
                  missingData: z.array(z.string()),
                  eligibleCandidate: z
                    .object({
                      parameter: z.enum(["HEATING_CURVE", "ROOM_SETPOINT_OFFSET"]),
                      direction: z.enum(["LOWER", "RAISE"]),
                      rationale: z.string(),
                      observationPlan: z.string(),
                    })
                    .nullable(),
                }),
              ),
            })
            .nullable(),
        })
        .nullable(),
    })
    .nullable(),
});

const toContract = (value: string) => value.toLowerCase().replaceAll("_", "-");

export type GetHeatingPerformanceResult =
  | { performance: HeatingPerformanceAnalysis }
  | { error: string; errors?: { message: string; code?: string }[]; retryAfter?: string };

// Deterministic multi-day heating performance computed by domu over recorded Vaillant snapshots,
// Netatmo rooms and manual gas meter readings.
export const getHeatingPerformance = async (
  client: GraphqlClient,
  { systemId, language }: HeatingAnalysisRequest,
): Promise<GetHeatingPerformanceResult> => {
  const variables: Record<string, unknown> = {
    systemId,
    ...(language && { language: language.toUpperCase() }),
  };
  const result = await client(query, variables);
  if (result.error)
    return { error: result.error, ...(result.retryAfter && { retryAfter: result.retryAfter }) };

  const answer = answerSchema.safeParse(result.data);
  if (!answer.success || !answer.data.vaillant?.system?.heatingPerformance) {
    return {
      error: "heating_performance_unavailable",
      ...(result.errors && { errors: result.errors }),
    };
  }

  const raw = answer.data.vaillant.system.heatingPerformance;
  return {
    performance: {
      algorithmVersion: raw.algorithmVersion,
      windowFrom: raw.windowFrom,
      windowTo: raw.windowTo,
      circuits: raw.circuits.map((circuit) => ({
        circuitId: circuit.circuitId,
        status: toContract(circuit.status) as AssessmentStatus,
        metrics: {
          ...circuit.metrics,
          rooms: circuit.metrics.rooms.map((room) => ({
            ...room,
            source: toContract(room.source) as "vaillant" | "netatmo",
          })),
        },
        observations: circuit.observations,
        missingData: circuit.missingData,
        eligibleCandidate: circuit.eligibleCandidate
          ? {
              parameter: toContract(
                circuit.eligibleCandidate.parameter,
              ) as PerformanceCandidate["parameter"],
              direction: toContract(
                circuit.eligibleCandidate.direction,
              ) as PerformanceCandidate["direction"],
              rationale: circuit.eligibleCandidate.rationale,
              observationPlan: circuit.eligibleCandidate.observationPlan,
            }
          : null,
      })),
    },
  };
};
