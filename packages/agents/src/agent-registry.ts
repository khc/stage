import type { Firestore } from "@google-cloud/firestore";

import { collections } from "./collections";
import { runModeSchema, type RunMode } from "./run-mode";

export type JsonSchema = Record<string, unknown>;
export type AgentInfo = {
  name: string;
  // How the UI titles the agent; the technical `name` is its identifier.
  displayName?: string;
  description?: string;
  inputSchema?: JsonSchema;
  outputSchema?: JsonSchema;
  // The run modes the agent supports; unset means job only.
  modes?: RunMode[];
};
export type AgentRegistry = {
  list: (jobName: string) => Promise<AgentInfo[]>;
  // Every registered agent of every job, ordered by job and then name.
  listAll: () => Promise<(AgentInfo & { jobName: string; jobDisplayName?: string })[]>;
  // Replaces everything registered for the job, so agents removed from the
  // image disappear from the registry on the next registration. The job's
  // display name, when given, is stored on each of its agents.
  register: (jobName: string, agents: AgentInfo[], displayName?: string) => Promise<void>;
};

const parseSchema = (value: unknown): JsonSchema | undefined => {
  if (typeof value !== "string") return undefined;
  try {
    return JSON.parse(value) as JsonSchema;
  } catch {
    return undefined;
  }
};

const parseModes = (value: unknown): RunMode[] =>
  Array.isArray(value)
    ? value.flatMap((mode) => {
        const parsed = runModeSchema.safeParse(mode);
        return parsed.success ? [parsed.data] : [];
      })
    : [];

const toAgentInfo = (doc: { get: (field: string) => unknown }): AgentInfo => {
  const info: AgentInfo = { name: doc.get("name") as string };
  const displayName = doc.get("displayName");
  if (typeof displayName === "string") info.displayName = displayName;
  const description = doc.get("description");
  if (description !== undefined) info.description = description as string;
  const inputSchema = parseSchema(doc.get("inputSchema"));
  if (inputSchema) info.inputSchema = inputSchema;
  const outputSchema = parseSchema(doc.get("outputSchema"));
  if (outputSchema) info.outputSchema = outputSchema;
  const modes = parseModes(doc.get("modes"));
  if (modes.length) info.modes = modes;
  return info;
};

export const createAgentRegistry = (
  db: Pick<Firestore, "collection" | "batch">,
): AgentRegistry => ({
  async list(jobName) {
    const stored = await db.collection(collections.agents).where("jobName", "==", jobName).get();
    return stored.docs.map(toAgentInfo).toSorted((a, b) => a.name.localeCompare(b.name));
  },

  async listAll() {
    const stored = await db.collection(collections.agents).get();
    return stored.docs
      .map((doc) => {
        const jobDisplayName = doc.get("jobDisplayName");
        return Object.assign(toAgentInfo(doc), {
          jobName: doc.get("jobName") as string,
          ...(typeof jobDisplayName === "string" && { jobDisplayName }),
        });
      })
      .toSorted((a, b) => a.jobName.localeCompare(b.jobName) || a.name.localeCompare(b.name));
  },

  async register(jobName, agents, displayName) {
    const collection = db.collection(collections.agents);
    const stored = await collection.where("jobName", "==", jobName).get();
    const keep = new Set(agents.map((agent) => agent.name));
    const batch = db.batch();
    for (const doc of stored.docs) if (!keep.has(doc.get("name"))) batch.delete(doc.ref);
    // Schemas are stored as JSON text: Firestore restricts nested arrays and
    // some key names that JSON Schema can contain.
    for (const agent of agents) {
      const { name, description, inputSchema, outputSchema, modes } = agent;
      batch.set(collection.doc(`${jobName}:${name}`), {
        jobName,
        name,
        ...(displayName && { jobDisplayName: displayName }),
        ...(agent.displayName && { displayName: agent.displayName }),
        ...(description && { description }),
        ...(inputSchema && { inputSchema: JSON.stringify(inputSchema) }),
        ...(outputSchema && { outputSchema: JSON.stringify(outputSchema) }),
        ...(modes?.length && { modes }),
        registeredAt: Date.now(),
      });
    }
    await batch.commit();
  },
});

const mode = (schema?: JsonSchema) =>
  schema?.type === "string" || schema === undefined ? "text/plain" : "application/json";

// A registered agent as an A2A-style Agent Card: a discovery document with the
// agent's skill and its input and output modes. It carries no endpoint, because
// this service does not speak the A2A protocol; the schemas ride along under
// `x-stage` so a consumer can still build and check messages.
export const toAgentCard = (jobName: string, info: AgentInfo) => {
  const inputModes = [mode(info.inputSchema)];
  const outputModes = [mode(info.outputSchema)];
  return {
    name: info.name,
    description: info.description ?? "",
    capabilities: { streaming: true },
    defaultInputModes: inputModes,
    defaultOutputModes: outputModes,
    skills: [
      {
        id: info.name,
        name: info.name,
        description: info.description ?? "",
        tags: [jobName],
        inputModes,
        outputModes,
      },
    ],
    "x-stage": {
      jobName,
      ...(info.inputSchema && { inputSchema: info.inputSchema }),
      ...(info.outputSchema && { outputSchema: info.outputSchema }),
      ...(info.modes && { modes: info.modes }),
    },
  };
};
