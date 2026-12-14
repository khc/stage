import { resolve } from "node:path";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Alias, type Plugin } from "vite";

// SPA routes that share a path with an API route: browser navigations get the app.
const isSpaRoute = (path: string) =>
  /^\/(tasks(\/[^/]+(\/sessions\/[^/]+)?)?|jobs(\/[^/]+)?)$/.test(path);

const appSrcDir = resolve(import.meta.dirname, "./src");
const uiPkgSrcDir = resolve(import.meta.dirname, "../../packages/ui/src");

// In dev mode, `@stage/ui` resolves straight to `packages/ui/src` for instant HMR.
// Both packages use `@/` internally, so resolve `@/` relative to the importing package.
function workspaceAliasPlugin(): Plugin {
  return {
    name: "stage-workspace-at-alias",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!source.startsWith("@/")) return null;
      const baseDir = importer?.startsWith(uiPkgSrcDir) ? uiPkgSrcDir : appSrcDir;
      return this.resolve(resolve(baseDir, source.slice(2)), importer, {
        ...options,
        skipSelf: true,
      });
    },
  };
}

const devUiAliases: Alias[] = [
  { find: /^@stage\/ui\/theme\/(.+\.css)$/, replacement: `${uiPkgSrcDir}/theme/$1` },
  { find: /^@stage\/ui\/theme$/, replacement: `${uiPkgSrcDir}/theme/index.ts` },
  { find: /^@stage\/ui\/components\/(.+)$/, replacement: `${uiPkgSrcDir}/components/$1` },
  { find: /^@stage\/ui\/blocks\/(.+)$/, replacement: `${uiPkgSrcDir}/blocks/$1` },
  { find: /^@stage\/ui\/hooks\/(.+)$/, replacement: `${uiPkgSrcDir}/hooks/$1` },
  { find: /^@stage\/ui\/utils$/, replacement: `${uiPkgSrcDir}/lib/utils.ts` },
  { find: /^@stage\/ui$/, replacement: `${uiPkgSrcDir}/index.ts` },
];

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, resolve(import.meta.dirname, "../.."), "");
  const target = env.SERVICE_URL ?? "http://localhost:3000";
  const proxy = {
    target,
    bypass: (req: { url?: string; headers: { accept?: string } }) =>
      isSpaRoute(req.url?.split("?")[0] ?? "") && req.headers.accept?.includes("text/html")
        ? "/index.html"
        : undefined,
  };
  const isDev = command === "serve";
  return {
    plugins: [...(isDev ? [workspaceAliasPlugin()] : []), react(), tailwindcss()],
    resolve: {
      dedupe: ["react", "react-dom"],
      alias: isDev ? devUiAliases : [{ find: "@", replacement: appSrcDir }],
    },
    server: {
      // IPv4 loopback, so the Traefik container can reach it through host.docker.internal (see infra/compose/traefik/dynamic.yml).
      host: "127.0.0.1",
      proxy: Object.fromEntries(
        ["/tasks", "/jobs", "/providers", "/health", "/events", "/docs", "/openapi.json"].map(
          (path) => [path, proxy],
        ),
      ),
    },
  };
});
