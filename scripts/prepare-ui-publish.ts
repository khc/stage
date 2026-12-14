// Rewrites a package's package.json in place on CI runners before publishing to GitHub Packages,
// mapping the repo-internal name (e.g. `@stage/ui`) to the owner-scoped registry name (`@khc/stage-ui`)
// and setting `version` from a `vX.Y.Z` Git tag.

const SEMVER_TAG = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;

export function preparePublishManifest(
  pkg: Record<string, unknown>,
  tag: string,
  publishName = "@khc/stage-ui",
): Record<string, unknown> {
  const match = SEMVER_TAG.exec(tag);
  if (!match) {
    throw new Error(`Expected semver tag vX.Y.Z, got ${JSON.stringify(tag)}`);
  }
  return {
    ...pkg,
    name: publishName,
    version: match[1]!,
  };
}

if (import.meta.main) {
  const tag = process.argv[2];
  const manifestPath = process.argv[3] ?? "packages/ui/package.json";
  const publishName = process.argv[4] ?? "@khc/stage-ui";

  if (!tag) {
    console.error("Usage: bun scripts/prepare-ui-publish.ts <vX.Y.Z> [manifestPath] [publishName]");
    process.exit(1);
  }

  const raw = (await Bun.file(manifestPath).json()) as Record<string, unknown>;
  const updated = preparePublishManifest(raw, tag, publishName);
  await Bun.write(manifestPath, `${JSON.stringify(updated, null, 2)}\n`);
}
