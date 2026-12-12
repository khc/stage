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

test("the Register agents action is as small as Create task, and the row has no Details button", async () => {
  const html = await renderWithApp(<JobsTable />, [
    [["jobs"], { jobs: [job("alpha-agents")] }],
    [["tasks"], { tasks: [] }],
  ]);
  const classOf = (label: string) =>
    new RegExp(`<button[^>]*class="([^"]*)"[^>]*>(?:(?!</button>)[\\s\\S])*${label}`).exec(
      html,
    )?.[1];
  const size = (label: string) => classOf(label)?.match(/\bh-\d+\b/)?.[0];
  expect(size("Create task")).toBe("h-7");
  expect(size("Register agents")).toBe(size("Create task"));
  expect(html).toContain("New task");
  expect(html).not.toContain("Details");
});

test("the jobs table pages by ten and shows the page controls", async () => {
  const many = Array.from({ length: 11 }, (_, i) => job(`job-${i}`));
  const html = await renderWithApp(<JobsTable />, [
    [["jobs"], { jobs: many }],
    [["tasks"], { tasks: [] }],
  ]);
  expect(html).toContain("10 of 11 jobs shown");
  expect(html).toContain("Page 1 of 2");
});

test("jobMatches finds a job by its display name or its technical name", () => {
  const row = { label: "Poet", name: "poet-agents" };
  expect(jobMatches(row, "poet")).toBe(true);
  expect(jobMatches(row, "  AGENTS ")).toBe(true);
  expect(jobMatches(row, "knowledge")).toBe(false);
});

test("the jobs table footer sits below the card, so the shadow covers only the header and the rows", async () => {
  const html = await renderWithApp(<JobsTable />, [
    [["jobs"], { jobs: [job("alpha-agents")] }],
    [["tasks"], { tasks: [] }],
  ]);
  expect(html).not.toContain('data-slot="card-footer"');
  expect(html).toMatch(
    /data-slot="card-content"[\s\S]*<\/div><div[^>]*>[^<]*<span>1 of 1 jobs shown/,
  );
});
