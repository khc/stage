import { expect, mock, test } from "bun:test";

import { createAgentRegistry, toAgentCard } from "./agent-registry";

const registerSetup = (stored: { name: string; id: string }[]) => {
  const doc = mock((id: string) => ({ id }));
  const get = mock(async () => ({
    docs: stored.map((s) => ({
      ref: { id: s.id },
      get: (f: string) => (f === "name" ? s.name : undefined),
    })),
  }));
  const where = mock((..._args: unknown[]) => ({ get }));
  const collection = mock((_name: string) => ({ where, doc }));
  const batch = {
    set: mock((..._a: unknown[]) => {}),
    delete: mock((..._a: unknown[]) => {}),
    commit: mock(async () => {}),
  };
  return {
    db: { collection, batch: () => batch } as never,
    where,
    batch,
    collection,
  };
};

test("registers a job's agents and removes ones no longer in the image", async () => {
  const { db, where, batch, collection } = registerSetup([
    { name: "old", id: "my-job:old" },
    { name: "assistant", id: "my-job:assistant" },
  ]);

  await createAgentRegistry(db).register("my-job", [
    { name: "assistant", description: "Helps" },
    { name: "researcher" },
  ]);

  expect(collection).toHaveBeenCalledWith("agents");
  expect(where).toHaveBeenCalledWith("jobName", "==", "my-job");
  expect(batch.delete).toHaveBeenCalledTimes(1);
  expect(batch.delete).toHaveBeenCalledWith({ id: "my-job:old" });
  const sets = batch.set.mock.calls as [{ id: string }, Record<string, unknown>][];
  expect(sets.map(([ref]) => ref.id)).toEqual(["my-job:assistant", "my-job:researcher"]);
  expect(sets[0]![1]).toMatchObject({
    jobName: "my-job",
    name: "assistant",
    description: "Helps",
  });
  expect(sets[1]![1]).not.toHaveProperty("description");
  expect(batch.commit).toHaveBeenCalledTimes(1);
});

test("lists a job's agents sorted by name", async () => {
  const docs = [{ name: "b", description: "Second" }, { name: "a" }].map((d) => ({
    get: (f: string) => (d as Record<string, unknown>)[f],
  }));
  const where = mock((..._a: unknown[]) => ({ get: async () => ({ docs }) }));
  const db = { collection: () => ({ where }) } as never;

  expect(await createAgentRegistry(db as never).list("my-job")).toEqual([
    { name: "a" },
    { name: "b", description: "Second" },
  ]);
  expect(where).toHaveBeenCalledWith("jobName", "==", "my-job");
});

test("stores schemas as JSON text and parses them back when listing", async () => {
  const input = {
    type: "object",
    properties: { a: { type: "array", items: { type: "string" } } },
  };
  const { db, batch } = registerSetup([]);
  await createAgentRegistry(db).register("my-job", [
    { name: "x", inputSchema: input, outputSchema: { type: "string" } },
    { name: "y" },
  ]);
  const sets = batch.set.mock.calls as [unknown, Record<string, unknown>][];
  expect(sets[0]![1].inputSchema).toBe(JSON.stringify(input));
  expect(sets[0]![1].outputSchema).toBe('{"type":"string"}');
  expect(sets[1]![1]).not.toHaveProperty("inputSchema");

  const docs = [{ name: "x", inputSchema: JSON.stringify(input), outputSchema: "not json" }].map(
    (d) => ({ get: (f: string) => (d as Record<string, unknown>)[f] }),
  );
  const where = mock((..._a: unknown[]) => ({ get: async () => ({ docs }) }));
  const listed = await createAgentRegistry({
    collection: () => ({ where }),
  } as never).list("my-job");
  expect(listed).toEqual([{ name: "x", inputSchema: input }]);
});

test("toAgentCard describes a structured agent as one JSON skill with its schemas", () => {
  const inputSchema = { type: "object", properties: { topic: { type: "string" } } };
  const card = toAgentCard("poet-agents", {
    name: "haiku",
    description: "Writes a haiku.",
    inputSchema,
    outputSchema: { type: "object" },
  });
  expect(card).toMatchObject({
    name: "haiku",
    description: "Writes a haiku.",
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    skills: [{ id: "haiku", tags: ["poet-agents"], inputModes: ["application/json"] }],
    "x-stage": { jobName: "poet-agents", inputSchema },
  });
});

test("toAgentCard treats string or missing schemas as plain text", () => {
  const card = toAgentCard("j", { name: "assistant", inputSchema: { type: "string" } });
  expect(card.defaultInputModes).toEqual(["text/plain"]);
  expect(card.defaultOutputModes).toEqual(["text/plain"]);
  expect(card.description).toBe("");
  expect(card["x-stage"]).not.toHaveProperty("outputSchema");
});

test("lists the agents of every job with their job name, ordered by job then name", async () => {
  const stored = [
    { jobName: "poet-agents", name: "limerick-poet" },
    { jobName: "generic-agents", name: "document-analyser", description: "Reads documents" },
    {
      jobName: "generic-agents",
      name: "assistant",
      outputSchema: JSON.stringify({ type: "string" }),
    },
  ];
  const get = mock(async () => ({
    docs: stored.map((s) => ({ get: (f: string) => (s as Record<string, unknown>)[f] })),
  }));
  const db = { collection: () => ({ get }) } as never;

  expect(await createAgentRegistry(db).listAll()).toEqual([
    { jobName: "generic-agents", name: "assistant", outputSchema: { type: "string" } },
    { jobName: "generic-agents", name: "document-analyser", description: "Reads documents" },
    { jobName: "poet-agents", name: "limerick-poet" },
  ]);
});

test("stores the job's display name on each agent only when given", async () => {
  const { db, batch } = registerSetup([]);
  await createAgentRegistry(db).register("my-job", [{ name: "a" }, { name: "b" }], "My job");
  await createAgentRegistry(db).register("other", [{ name: "c" }]);
  const sets = batch.set.mock.calls as [unknown, Record<string, unknown>][];
  expect(sets[0]![1].jobDisplayName).toBe("My job");
  expect(sets[1]![1].jobDisplayName).toBe("My job");
  expect(sets[2]![1]).not.toHaveProperty("jobDisplayName");
});

test("listAll returns the job display name only for documents that have one", async () => {
  const stored = [
    { jobName: "a-job", name: "x", jobDisplayName: "A job" },
    { jobName: "b-job", name: "y" },
    { jobName: "c-job", name: "z", jobDisplayName: 3 },
  ];
  const get = mock(async () => ({
    docs: stored.map((s) => ({ get: (f: string) => (s as Record<string, unknown>)[f] })),
  }));
  const db = { collection: () => ({ get }) } as never;
  expect(await createAgentRegistry(db).listAll()).toEqual([
    { jobName: "a-job", name: "x", jobDisplayName: "A job" },
    { jobName: "b-job", name: "y" },
    { jobName: "c-job", name: "z" },
  ]);
});

test("stores an agent's display name only when it has one, and reads it back", async () => {
  const { db, batch } = registerSetup([]);
  await createAgentRegistry(db).register("my-job", [
    { name: "a", displayName: "Agent A" },
    { name: "b" },
  ]);
  const sets = batch.set.mock.calls as [unknown, Record<string, unknown>][];
  expect(sets[0]![1].displayName).toBe("Agent A");
  expect(sets[1]![1]).not.toHaveProperty("displayName");

  const docs = [
    { jobName: "j", name: "a", displayName: "Agent A" },
    { jobName: "j", name: "b" },
    { jobName: "j", name: "c", displayName: 3 },
  ].map((d) => ({ get: (f: string) => (d as Record<string, unknown>)[f] }));
  const where = mock((..._a: unknown[]) => ({ get: async () => ({ docs }) }));
  const db2 = { collection: () => ({ where, get: async () => ({ docs }) }) } as never;
  expect(await createAgentRegistry(db2).list("j")).toEqual([
    { name: "a", displayName: "Agent A" },
    { name: "b" },
    { name: "c" },
  ]);
  expect((await createAgentRegistry(db2).listAll())[0]).toMatchObject({ displayName: "Agent A" });
});

test("stores modes only when set and non-empty, and reads back the valid ones", async () => {
  const { db, batch } = registerSetup([]);
  await createAgentRegistry(db).register("my-job", [
    { name: "both", modes: ["quick", "workflow"] },
    { name: "none" },
    { name: "empty", modes: [] },
  ]);
  const sets = batch.set.mock.calls as [unknown, Record<string, unknown>][];
  expect(sets[0]![1].modes).toEqual(["quick", "workflow"]);
  expect(sets[1]![1]).not.toHaveProperty("modes");
  expect(sets[2]![1]).not.toHaveProperty("modes");

  const docs = [
    { name: "both", modes: ["quick", "workflow"] },
    { name: "mixed", modes: ["quick", "bogus", 3] },
    { name: "invalid", modes: ["bogus"] },
    { name: "notarray", modes: "quick" },
    { name: "none" },
  ].map((d) => ({ get: (f: string) => (d as Record<string, unknown>)[f] }));
  const where = mock((..._a: unknown[]) => ({ get: async () => ({ docs }) }));
  const listed = await createAgentRegistry({ collection: () => ({ where }) } as never).list("j");
  expect(listed).toEqual([
    { name: "both", modes: ["quick", "workflow"] },
    { name: "invalid" },
    { name: "mixed", modes: ["quick"] },
    { name: "none" },
    { name: "notarray" },
  ]);
});

test("toAgentCard carries the modes under x-stage", () => {
  expect(toAgentCard("j", { name: "a", modes: ["quick"] })["x-stage"]).toMatchObject({
    modes: ["quick"],
  });
  expect(toAgentCard("j", { name: "a" })["x-stage"]).not.toHaveProperty("modes");
});
