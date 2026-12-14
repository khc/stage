import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { defineMain } from "@storybook/react-vite/node";
import tailwindcss from "@tailwindcss/vite";

import { devUiAliases, toAliasList, workspaceAtAlias } from "../../../packages/ui/vite.ts";

// In a monorepo the addons and framework are resolved to their absolute paths.
const getAbsolutePath = (value: string) =>
  dirname(fileURLToPath(import.meta.resolve(`${value}/package.json`)));

export default defineMain({
  stories: ["../stories/**/*.mdx", "../stories/**/*.stories.@(ts|tsx)"],
  addons: [getAbsolutePath("@storybook/addon-a11y"), getAbsolutePath("@storybook/addon-docs")],
  framework: getAbsolutePath("@storybook/react-vite"),
  viteFinal: (config, { configType }) => {
    const isDev = configType === "DEVELOPMENT";
    return {
      ...config,
      plugins: [...(config.plugins ?? []), ...(isDev ? [workspaceAtAlias()] : []), tailwindcss()],
      resolve: {
        ...config.resolve,
        dedupe: ["react", "react-dom"],
        alias: isDev
          ? [...devUiAliases, ...toAliasList(config.resolve?.alias)]
          : config.resolve?.alias,
      },
    };
  },
});
