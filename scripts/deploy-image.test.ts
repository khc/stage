import { expect, test } from "bun:test";

import {
  checkTarget,
  deployTarget,
  imageRef,
  requireOneImageForDigest,
  selectTargets,
  validateArgs,
} from "./deploy-image";

const done = [{ promise: async () => [] }];
const deploy = { project: "p", region: "r1" };

test("imageRef joins a tag with : and a digest with @", () => {
  expect(imageRef("r/stage/x", "1.0.0")).toBe("r/stage/x:1.0.0");
  expect(imageRef("r/stage/x", "sha256:abc")).toBe("r/stage/x@sha256:abc");
});

test("deployTarget swaps the image of a service's first container", async () => {
  const updated: unknown[] = [];
  const clients = {
    jobs: {} as never,
    services: {
      getService: async (req: { name: string }) => {
        expect(req.name).toBe("projects/p/locations/r1/services/svc");
        return [{ template: { containers: [{ image: "old", env: [] }, { image: "sidecar" }] } }];
      },
      updateService: async (req: unknown) => (updated.push(req), done),
    },
  };
  const ref = await deployTarget(
    clients as never,
    deploy,
    { kind: "services", name: "svc", image: "reg/x" },
    "2",
  );
  expect(ref).toBe("reg/x:2");
  expect(updated).toEqual([
    {
      service: { template: { containers: [{ image: "reg/x:2", env: [] }, { image: "sidecar" }] } },
    },
  ]);
});

test("deployTarget swaps the image of a job's first container", async () => {
  const updated: unknown[] = [];
  const clients = {
    jobs: {
      getJob: async () => [{ template: { template: { containers: [{ image: "old" }] } } }],
      updateJob: async (req: unknown) => (updated.push(req), done),
    },
    services: {} as never,
  };
  await deployTarget(
    clients as never,
    deploy,
    { kind: "jobs", name: "job", image: "reg/y" },
    "sha256:a",
  );
  expect(updated).toEqual([
    { job: { template: { template: { containers: [{ image: "reg/y@sha256:a" }] } } } },
  ]);
});

test("deployTarget rejects a resource without containers", async () => {
  const clients = { jobs: {} as never, services: { getService: async () => [{ template: {} }] } };
  await expect(
    deployTarget(clients as never, deploy, { kind: "services", name: "svc", image: "reg/x" }, "1"),
  ).rejects.toThrow("No container to update");
});

const digest = `sha256:${"a".repeat(64)}`;

test("validateArgs accepts an allowed env with a tag or a full digest", () => {
  expect(() => validateArgs("dev", "1.0.0")).not.toThrow();
  expect(() => validateArgs("prd", digest)).not.toThrow();
  expect(() => validateArgs("lcl", "latest")).not.toThrow();
});

test("validateArgs rejects an env outside lcl, dev and prd", () => {
  expect(() => validateArgs("../../..", "1.0.0")).toThrow("env must be one of");
  expect(() => validateArgs(undefined, "1.0.0")).toThrow("env must be one of");
  // The old names are not accepted: env codes follow docs/naming-rules.md.
  expect(() => validateArgs("local", "1.0.0")).toThrow("env must be one of");
  expect(() => validateArgs("prod", "1.0.0")).toThrow("env must be one of");
});

test("validateArgs rejects latest and malformed tags outside lcl", () => {
  expect(() => validateArgs("prd", "latest")).toThrow("latest is only allowed for lcl");
  expect(() => validateArgs("dev", "LATEST")).toThrow("latest is only allowed for lcl");
  expect(() => validateArgs("dev", "sha256:abc")).toThrow("tag must be");
  expect(() => validateArgs("dev", "a b")).toThrow("tag must be");
  expect(() => validateArgs("dev", undefined)).toThrow("tag must be");
});

const targets = [
  { kind: "jobs" as const, name: "job-a", image: "r/a" },
  { kind: "services" as const, name: "svc-b", image: "r/b" },
];

test("selectTargets returns all targets without names, or the named ones", () => {
  expect(selectTargets(targets, [])).toEqual(targets);
  expect(selectTargets(targets, ["svc-b"])).toEqual(targets.slice(1));
});

test("selectTargets rejects an unknown target name", () => {
  expect(() => selectTargets(targets, ["nope"])).toThrow("Unknown target: nope");
});

test("checkTarget passes when the running image is the expected one, and fails otherwise", async () => {
  const clients = {
    jobs: {} as never,
    services: { getService: async () => [{ template: { containers: [{ image: "reg/x:2" }] } }] },
  };
  const target = { kind: "services" as const, name: "svc", image: "reg/x" };
  expect(await checkTarget(clients as never, deploy, target, "2")).toBe("reg/x:2");
  await expect(checkTarget(clients as never, deploy, target, "3")).rejects.toThrow(
    "running reg/x:2, expected reg/x:3",
  );
});

test("requireOneImageForDigest rejects a digest for targets that use different images", () => {
  expect(() => requireOneImageForDigest(targets, digest)).toThrow(
    "A sha256 digest identifies one image",
  );
});

test("requireOneImageForDigest accepts a digest for targets of one image, and tags for any", () => {
  const sameImage = [
    { kind: "jobs" as const, name: "job-a", image: "r/a" },
    { kind: "services" as const, name: "svc-a", image: "r/a" },
  ];
  expect(() => requireOneImageForDigest(sameImage, digest)).not.toThrow();
  expect(() => requireOneImageForDigest(targets, "1.0.0")).not.toThrow();
});
