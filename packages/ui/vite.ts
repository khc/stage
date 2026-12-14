import { resolve } from "node:path";

import type { Alias, AliasOptions, Plugin } from "vite";

// For the Vite apps that use `@stage/ui` (apps/ui, apps/storybook): in dev, `@stage/ui` resolves straight to
// this package's source for instant HMR, with no build. Not part of the published package.
export const uiSrcDir = resolve(import.meta.dirname, "src");

export const devUiAliases: Alias[] = [
  { find: /^@stage\/ui\/theme\/(.+\.css)$/, replacement: `${uiSrcDir}/theme/$1` },
  { find: /^@stage\/ui\/theme$/, replacement: `${uiSrcDir}/theme/index.ts` },
  { find: /^@stage\/ui\/components\/(.+)$/, replacement: `${uiSrcDir}/components/$1` },
  { find: /^@stage\/ui\/blocks\/(.+)$/, replacement: `${uiSrcDir}/blocks/$1` },
  { find: /^@stage\/ui\/hooks\/(.+)$/, replacement: `${uiSrcDir}/hooks/$1` },
  { find: /^@stage\/ui\/utils$/, replacement: `${uiSrcDir}/lib/utils.ts` },
  { find: /^@stage\/ui$/, replacement: `${uiSrcDir}/index.ts` },
];

// `@stage/ui` and an app both use `@/` for their own files: resolve it against the importing package.
export function workspaceAtAlias(appSrcDir?: string): Plugin {
  return {
    name: "stage-workspace-at-alias",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!source.startsWith("@/")) return null;
      const baseDir = importer?.startsWith(uiSrcDir) ? uiSrcDir : appSrcDir;
      if (!baseDir) return null;
      return this.resolve(resolve(baseDir, source.slice(2)), importer, {
        ...options,
        skipSelf: true,
      });
    },
  };
}

// Vite's `resolve.alias` is an object or a list; a config that adds aliases keeps the ones already there.
export const toAliasList = (alias: AliasOptions | undefined): Alias[] =>
  Array.isArray(alias)
    ? alias
    : Object.entries(alias ?? {}).map(([find, replacement]) => ({ find, replacement }));
