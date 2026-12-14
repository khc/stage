import { resolve } from "node:path";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

import { devUiAliases, workspaceAtAlias } from "../../packages/ui/vite.ts";

// SPA routes that share a path with an API route: browser navigations get the app.
const isSpaRoute = (path: string) =>
  /^\/(tasks(\/[^/]+(\/sessions\/[^/]+)?)?|jobs(\/[^/]+)?)$/.test(path);

const appSrcDir = resolve(import.meta.dirname, "./src");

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
    plugins: [...(isDev ? [workspaceAtAlias(appSrcDir)] : []), react(), tailwindcss()],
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
