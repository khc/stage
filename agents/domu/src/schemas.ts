import { z } from "zod";

// The contracts of domu's heating-curve analyst, re-declared here (domu is a separate repository).
// Keep them in step with domu's `@domu/contracts` heating analysis schema and GraphQL `heatingAnalysis`.
export const analystLanguages = ["en", "pl"] as const;
export type AnalystLanguage = (typeof analystLanguages)[number];

export const heatingAnalysisRequestSchema = z.object({
  systemId: z.string().min(1),
  // The language of the recommendation; English when absent.
  language: z.enum(analystLanguages).optional(),
});
export type HeatingAnalysisRequest = z.infer<typeof heatingAnalysisRequestSchema>;

export const heatingCheckResultSchema = z.object({
  name: z.string(),
  status: z.enum(["ok", "warn", "unknown"]),
  value: z.union([z.string(), z.number()]).optional(),
  source: z.enum(["vaillant", "third-party", "heuristic"]),
  explanation: z.string(),
});

export const heatingCircuitAnalysisSchema = z.object({
  circuitId: z.string(),
  verdict: z.enum(["ok", "needs-attention", "not-enough-data"]),
  checks: z.array(heatingCheckResultSchema),
  missingInformation: z.array(z.string()),
});

export const heatingAnalysisSchema = z.object({
  circuits: z.array(heatingCircuitAnalysisSchema),
});
export type HeatingAnalysis = z.infer<typeof heatingAnalysisSchema>;

// Whether the settings are sound and whether the heating performs: independent questions.
export const assessmentStatusSchema = z.enum([
  "ok",
  "needs-attention",
  "insufficient-data",
  "not-evaluated",
]);
export type AssessmentStatus = z.infer<typeof assessmentStatusSchema>;

export const performanceCandidateSchema = z.object({
  parameter: z.enum(["heating-curve", "room-setpoint-offset"]),
  direction: z.enum(["lower", "raise"]),
  rationale: z.string(),
  observationPlan: z.string(),
});
export type PerformanceCandidate = z.infer<typeof performanceCandidateSchema>;

export const heatingCircuitPerformanceSchema = z.object({
  circuitId: z.string(),
  status: assessmentStatusSchema,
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
        source: z.enum(["vaillant", "netatmo"]),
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
  eligibleCandidate: performanceCandidateSchema.nullable(),
});
export type HeatingCircuitPerformance = z.infer<typeof heatingCircuitPerformanceSchema>;

export const heatingPerformanceAnalysisSchema = z.object({
  algorithmVersion: z.string(),
  windowFrom: z.string().nullable(),
  windowTo: z.string().nullable(),
  circuits: z.array(heatingCircuitPerformanceSchema),
});
export type HeatingPerformanceAnalysis = z.infer<typeof heatingPerformanceAnalysisSchema>;

const recommendationSchema = z.object({
  change: z.string().min(1),
  reason: z.string().min(1),
  observe: z.string().min(1),
});

// The model supplies only judgment: one recommendation, or null, per circuit. Deterministic check
// explanations are already translated by domu via `heatingAnalysis(language:)`.
export const heatingCurveAnalystAdviceSchema = z.object({
  circuits: z.array(
    z.object({
      circuitId: z.string(),
      recommendation: recommendationSchema.nullable(),
    }),
  ),
});

export const heatingCurveAnalystResponseSchema = z.object({
  circuits: z.array(
    heatingCircuitAnalysisSchema.extend({
      configurationStatus: assessmentStatusSchema,
      performanceStatus: assessmentStatusSchema,
      recommendation: recommendationSchema.nullable(),
    }),
  ),
});
export type HeatingCurveAnalystResponse = z.infer<typeof heatingCurveAnalystResponseSchema>;
