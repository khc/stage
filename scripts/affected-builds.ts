// Which `task build:*` runs a set of changed files needs: an image is affected when a file it copies
// changes (see docker/Dockerfile.*). Tests are in no image, so they affect nothing.

const root = ["package.json", "bun.lock"];
const agentsShared = [
  "packages/agents/",
  "packages/http/",
  "packages/ingestion/",
  "packages/tools/",
  "docker/Dockerfile.agents",
  ...root,
];
const services = [
  {
    task: "build:extract-service",
    inputs: [
      "apps/extract-service/",
      "packages/http/",
      "docker/Dockerfile.extract-service",
      ...root,
    ],
  },
  {
    task: "build:control-service",
    inputs: [
      "apps/control-service/",
      "packages/agents/",
      "packages/http/",
      "docker/Dockerfile.control-service",
      ...root,
    ],
  },
  {
    task: "build:ui",
    inputs: [
      "apps/ui/",
      "packages/ui/",
      "apps/control-service/",
      "packages/agents/",
      "packages/http/",
      "assets/image.svg",
      "docker/Dockerfile.ui",
      ...root,
    ],
  },
];

const isTest = (file: string) => /\.test\.tsx?$/.test(file);
const touches = (files: string[], inputs: string[]) =>
  files.some((file) => inputs.some((input) => file === input || file.startsWith(input)));

// The build tasks to run, one per line, in the order of `task build`. The agents image is built per job.
export const affectedBuilds = (changed: string[], jobs: string[]): string[] => {
  const files = changed.filter((file) => !isTest(file));
  const agents = touches(files, agentsShared)
    ? jobs
    : jobs.filter((job) => touches(files, [`agents/${job}/`]));
  return [
    ...(agents.length ? [`build:agents JOBS="${agents.join(" ")}"`] : []),
    ...services.filter(({ inputs }) => touches(files, inputs)).map(({ task }) => task),
  ];
};

const lines = (output: string) => output.split("\n").filter(Boolean);

// Staged, unstaged and untracked files, relative to the repo root.
const changedFiles = async () => {
  const [tracked, untracked] = await Promise.all([
    Bun.$`git diff --name-only HEAD`.text(),
    Bun.$`git ls-files --others --exclude-standard`.text(),
  ]);
  return [...new Set([...lines(tracked), ...lines(untracked)])];
};

if (import.meta.main) {
  const builds = affectedBuilds(await changedFiles(), process.argv.slice(2));
  if (!builds.length) console.error("No image is affected by the changes.");
  console.log(builds.join("\n"));
}
