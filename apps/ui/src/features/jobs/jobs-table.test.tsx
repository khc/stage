import { expect, test } from "bun:test";

import type { Job } from "@/lib/api";
import { renderWithApp } from "@/test-utils";

import { JobsTable, jobMatches } from "./jobs-table";

const job = (name: string) => ({ name: `projects/p/locations/us-central1/jobs/${name}` }) as Job;

test("the jobs table titles a job by its display name and keeps the resource name", async () => {
  const html = await renderWithApp(<JobsTable />, [
    [["jobs"], { jobs: [{ ...job("poet-agents"), displayName: "Poet" } as Job] }],
    [["tasks"], { tasks: [] }],
  ]);
  expect(html).toContain("Poet");
  expect(html).toContain("jobs/poet-agents");
});

test("the jobs table has a row per job and a footer with the count and refresh rate", async () => {
  const html = await renderWithApp(<JobsTable />, [
    [["jobs"], { jobs: [job("alpha-agents"), job("beta-agents")] }],
    [["tasks"], { tasks: [{ taskId: "t", name: "n", prompt: "p", jobName: "alpha-agents" }] }],
  ]);
  expect(html).toContain("alpha-agents");
  expect(html).toContain("beta-agents");
  expect(html).toContain("us-central1");
  expect(html).toContain("2 of 2 jobs shown");
  expect(html).toContain("Refreshes every 15 seconds");
});

test("the jobs table badges a registered agent by its display name", async () => {
  const html = await renderWithApp(<JobsTable />, [
    [["jobs"], { jobs: [job("poet-agents")] }],
    [["tasks"], { tasks: [] }],
    [["agents", "poet-agents"], { agents: [{ name: "haiku-poet", displayName: "Haiku poet" }] }],
  ]);
  expect(html).toContain("Haiku poet");
  expect(html).not.toContain(">haiku-poet<");
});

test("jobMatches finds a job by its display name or its technical name", () => {
  const row = { label: "Poet", name: "poet-agents" };
  expect(jobMatches(row, "poet")).toBe(true);
  expect(jobMatches(row, "  AGENTS ")).toBe(true);
  expect(jobMatches(row, "knowledge")).toBe(false);
});
