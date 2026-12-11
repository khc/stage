import type { Context } from "@google/adk";

import { heatingAnalysisRequestSchema } from "./schemas";

// The request the task was started with, read from the user's message. The tools use it and ignore
// what the model passes them, so the model cannot analyse another system or invent building facts.
export const requestOf = (context: Context | undefined) => {
  const text = context?.userContent?.parts?.find((part) => typeof part.text === "string")?.text;
  try {
    const request = heatingAnalysisRequestSchema.safeParse(JSON.parse(text ?? ""));
    return request.success ? request.data : undefined;
  } catch {
    return undefined;
  }
};
