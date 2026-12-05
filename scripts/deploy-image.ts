// Deploys an image to the Cloud Run jobs and services Terraform created (the `deploy` output of the
// Terraform root); Terraform ignores their image after the first create. Floci (`local`) and GCP use the
// same v2 SDK clients; only the endpoint differs.
// Usage: bun scripts/deploy-image.ts [--check] <local|dev|prod> <tag|sha256:digest> [target...]
// `--check` changes nothing: it fails for every target that does not run the expected image (Terraform no
// longer reports image drift). Target names (from the `deploy` output) limit the run to those targets.
import { JobsClient, ServicesClient } from "@google-cloud/run";
import { $ } from "bun";

type Target = { kind: "jobs" | "services"; name: string; image: string };
export type Deploy = { project: string; region: string; targets: Target[] };
type Clients = {
  jobs: Pick<JobsClient, "getJob" | "updateJob">;
  services: Pick<ServicesClient, "getService" | "updateService">;
};

const ENVS = ["local", "dev", "prod"];
// The rule of `image_tag` in infra/modules/gcp-app/variables.tf: Terraform no longer checks later images.
const TAG = /^(sha256:[a-f0-9]{64}|[A-Za-z0-9_][A-Za-z0-9._-]{0,127})$/;

export const validateArgs = (env: string | undefined, tag: string | undefined) => {
  if (!env || !ENVS.includes(env)) throw new Error(`env must be one of ${ENVS.join(", ")}`);
  if (!tag || !TAG.test(tag)) throw new Error("tag must be a tag or sha256:<64 hex> digest");
  if (env !== "local" && tag.toLowerCase() === "latest")
    throw new Error("latest is only allowed for local");
};

export const selectTargets = (targets: Target[], names: string[]) => {
  const unknown = names.find((name) => !targets.some((target) => target.name === name));
  if (unknown) throw new Error(`Unknown target: ${unknown}`);
  return names.length ? targets.filter((target) => names.includes(target.name)) : targets;
};

export const imageRef = (image: string, tag: string) =>
  `${image}${tag.startsWith("sha256:") ? "@" : ":"}${tag}`;

const withImage = <T extends { image?: string | null }>(
  containers: T[] | null | undefined,
  image: string,
) => {
  if (!containers?.length) throw new Error("No container to update");
  containers[0]!.image = image;
};

const resourcePath = (
  { project, region }: Pick<Deploy, "project" | "region">,
  { kind, name }: Target,
) => `projects/${project}/locations/${region}/${kind}/${name}`;

const currentImage = async (
  { jobs, services }: Clients,
  deploy: Pick<Deploy, "project" | "region">,
  target: Target,
) => {
  const name = resourcePath(deploy, target);
  if (target.kind === "jobs") {
    const [job] = await jobs.getJob({ name });
    return job.template?.template?.containers?.[0]?.image;
  }
  const [service] = await services.getService({ name });
  return service.template?.containers?.[0]?.image;
};

// Read-only: throws when the target does not run the expected image.
export const checkTarget = async (
  clients: Clients,
  deploy: Pick<Deploy, "project" | "region">,
  target: Target,
  tag: string,
) => {
  const expected = imageRef(target.image, tag);
  const running = await currentImage(clients, deploy, target);
  if (running !== expected) throw new Error(`running ${running}, expected ${expected}`);
  return expected;
};

// Reads the resource, swaps the first container's image and writes it back: a new revision (service) or
// a new job definition. Waits for the operation to finish.
export const deployTarget = async (
  { jobs, services }: Clients,
  deploy: Pick<Deploy, "project" | "region">,
  target: Target,
  tag: string,
) => {
  const path = resourcePath(deploy, target);
  const ref = imageRef(target.image, tag);
  if (target.kind === "jobs") {
    const [job] = await jobs.getJob({ name: path });
    withImage(job.template?.template?.containers, ref);
    const [operation] = await jobs.updateJob({ job });
    await operation.promise();
  } else {
    const [service] = await services.getService({ name: path });
    withImage(service.template?.containers, ref);
    const [operation] = await services.updateService({ service });
    await operation.promise();
  }
  return ref;
};

// Floci needs no credentials and speaks plain REST over http.
const noAuth = {
  universeDomain: "googleapis.com",
  getRequestHeaders: async () => ({}),
  fetch: (url: string, init?: RequestInit) =>
    fetch(url, { method: init?.method, headers: init?.headers, body: init?.body }),
};

const clientOptions = (emulator: string | undefined) => {
  if (!emulator) return {};
  const { hostname, port } = new URL(`http://${emulator}`);
  return {
    fallback: "rest" as const,
    apiEndpoint: hostname,
    port,
    protocol: "http",
    authClient: noAuth as never,
  };
};

if (import.meta.main) {
  const args = Bun.argv.slice(2);
  const check = args.includes("--check");
  const [env, tag, ...names] = args.filter((arg) => arg !== "--check");
  validateArgs(env, tag);
  const local = env === "local";
  const root = local ? "infra/envs/local" : `infra/envs/gcp/${env}/app`;
  const deploy: Deploy = await $`terraform -chdir=${root} output -json deploy`.json();
  const targets = selectTargets(deploy.targets, names);
  const options = clientOptions(
    local ? process.env.CLOUD_RUN_EMULATOR_HOST || "localhost:4588" : undefined,
  );
  const clients = { jobs: new JobsClient(options), services: new ServicesClient(options) };
  const run = check ? checkTarget : deployTarget;
  let failed = 0;
  for (const target of targets) {
    try {
      console.log(`${target.name} -> ${await run(clients, deploy, target, tag!)}`);
    } catch (err) {
      failed++;
      console.error(`${target.name} failed: ${err instanceof Error ? err.message : err}`);
    }
  }
  console.log(`${targets.length - failed} ok, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}
