import { expect, test } from "bun:test";

import { preparePublishManifest } from "./prepare-ui-publish";

test("rewrites package name to @khc/stage-ui and extracts semver from v-tag", () => {
  const out = preparePublishManifest(
    { name: "@stage/ui", version: "0.1.0", private: false },
    "v1.2.3",
  );
  expect(out.name).toBe("@khc/stage-ui");
  expect(out.version).toBe("1.2.3");
  expect(out.private).toBe(false);
});

test("supports custom publishName and prerelease tags", () => {
  const out = preparePublishManifest(
    { name: "@stage/ui", version: "0.1.0" },
    "v2.0.0-rc.1",
    "@acme/stage-ui",
  );
  expect(out.name).toBe("@acme/stage-ui");
  expect(out.version).toBe("2.0.0-rc.1");
});

test("rejects non-semver tags", () => {
  expect(() => preparePublishManifest({ name: "@stage/ui", version: "0.1.0" }, "main")).toThrow();
  expect(() => preparePublishManifest({ name: "@stage/ui", version: "0.1.0" }, "v1.2")).toThrow();
  expect(() => preparePublishManifest({ name: "@stage/ui", version: "0.1.0" }, "1.2.3")).toThrow();
});
