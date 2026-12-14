import { expect, test } from "bun:test";

import { affectedBuilds } from "./affected-builds";

const jobs = ["generic", "poet", "knowledge", "orchestrator"];

test("a change in one agent app builds only that agent's image", () => {
  expect(affectedBuilds(["agents/poet/src/main.ts"], jobs)).toEqual(['build:agents JOBS="poet"']);
});

test("a change in code every agent image copies builds all of them", () => {
  expect(affectedBuilds(["packages/tools/src/render-ui.ts"], jobs)).toEqual([
    'build:agents JOBS="generic poet knowledge orchestrator"',
  ]);
});

test("a service change builds that service; the dashboard also copies the control service", () => {
  expect(affectedBuilds(["apps/extract-service/src/app.ts"], jobs)).toEqual([
    "build:extract-service",
  ]);
  expect(affectedBuilds(["apps/control-service/src/app.ts"], jobs)).toEqual([
    "build:control-service",
    "build:ui",
  ]);
  expect(affectedBuilds(["apps/ui/src/main.tsx"], jobs)).toEqual(["build:ui"]);
  expect(affectedBuilds(["packages/ui/src/components/card.tsx"], jobs)).toEqual(["build:ui"]);
});

test("packages/http reaches every image; the lockfile reaches every image", () => {
  const all = [
    'build:agents JOBS="generic poet knowledge orchestrator"',
    "build:extract-service",
    "build:control-service",
    "build:ui",
  ];
  expect(affectedBuilds(["packages/http/src/errors.ts"], jobs)).toEqual(all);
  expect(affectedBuilds(["bun.lock"], jobs)).toEqual(all);
});

test("a Dockerfile builds only its own image", () => {
  expect(affectedBuilds(["docker/Dockerfile.ui"], jobs)).toEqual(["build:ui"]);
  expect(affectedBuilds(["docker/Dockerfile.agents"], jobs)).toEqual([
    'build:agents JOBS="generic poet knowledge orchestrator"',
  ]);
});

test("tests, docs and other files that no image copies build nothing", () => {
  expect(
    affectedBuilds(
      ["apps/ui/src/a.test.tsx", "agents/poet/src/b.test.ts", "docs/api.md", ".plans/plan.md"],
      jobs,
    ),
  ).toEqual([]);
});

test("a folder name is not a prefix of another: apps/ui-kit does not build the dashboard", () => {
  expect(affectedBuilds(["apps/ui-kit/index.ts"], jobs)).toEqual([]);
});

test("only the agents in JOBS are built", () => {
  expect(affectedBuilds(["agents/poet/src/main.ts"], ["generic"])).toEqual([]);
});
