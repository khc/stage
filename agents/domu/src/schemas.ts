import { z } from "zod";

// The contracts of domu's heating-curve analyst, re-declared here (domu is a separate repository).
// Keep them in step with domu's `heatingCurveAnalystResponseSchema` and its GraphQL `heatingAnalysis`.
export const heatingBuildingContextSchema = z.object({
  heatSource: z.enum(["gas", "heat-pump"]).optional(),
  emitter: z.enum(["radiators", "underfloor", "fan-coils"]).optional(),
  buildingStandard: z.enum(["new", "renovated", "partly-renovated", "unrenovated"]).optional(),
  thermalMass: z.enum(["heavy", "light"]).optional(),
  designHeatLoadKw: z.number().positive().optional(),
  designFlowTemperature: z.number().optional(),
  designOutdoorTemperature: z.number().optional(),
});
export type HeatingBuildingContext = z.infer<typeof heatingBuildingContextSchema>;

export const analystLanguages = ["en", "pl"] as const;
export type AnalystLanguage = (typeof analystLanguages)[number];

export const heatingAnalysisRequestSchema = z.object({
  systemId: z.string().min(1),
  building: heatingBuildingContextSchema,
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

const recommendationSchema = z.object({
  change: z.string().min(1),
  reason: z.string().min(1),
  observe: z.string().min(1),
});

// The model supplies only judgment: one recommendation, or null, per circuit.
export const heatingCurveAnalystAdviceSchema = z.object({
  circuits: z.array(
    z.object({ circuitId: z.string(), recommendation: recommendationSchema.nullable() }),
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
