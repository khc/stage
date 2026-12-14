# `@stage/ui` (`packages/ui`) Design

## Intent & Why

Extract Stage's reusable UI primitives, composed UI blocks, and theme system out of `apps/ui` into a standalone workspace package at `packages/ui` (`@stage/ui`).

The driver is reusing Stage's components and visual theme in another repository (`domu`) while keeping `apps/ui` (renamed to `@stage/app`) as the primary in-repo consumer — starting with local `file:` linking during development and backed by a GitHub Packages CI publish pipeline for remote/CI installs.

## Goals

- Rename `apps/ui` from `@stage/ui` to `@stage/app` so `packages/ui` owns the `@stage/ui` package name.
- Extract all 38 shadcn (`base-nova` / `@base-ui/react`) + AI Elements primitives, the 10 app-agnostic composed Stage blocks, and the theme system (CSS palettes, tokens, fonts, `ThemeProvider`, and pickers) into `packages/ui`.
- Publish `packages/ui` to GitHub Packages (`https://npm.pkg.github.com`) on `v*.*.*` tags via GitHub Actions, rewriting its publish-time name to `@khc/stage-ui` in the runner so it satisfies GitHub Packages' repo-owner scope requirement while keeping `@stage/ui` in the repo.
- Support local cross-repo development in `domu` via `"@stage/ui": "file:../stage/packages/ui"` as well as registry installs via `"@stage/ui": "npm:@khc/stage-ui@^x.y.z"` so consumer imports stay `@stage/ui/...` in both modes.
- Keep `apps/ui` (`@stage/app`) working with zero visual or behavioral regressions, consuming `@stage/ui` via `"workspace:*"`.
- Keep `bunx --bun shadcn@latest add <name>` working cleanly inside `packages/ui`.
- Keep Tailwind CSS v4 class discovery automatic for consumers (`@source` in the package's theme stylesheet) so `domu` only needs `@import "@stage/ui/theme/styles.css";`.

## Non-Goals

- Moving Stage-domain UI (`app-sidebar`, `agent-trace`, `stage-wordmark`, `features/*`, A2UI renderer/styles) into `packages/ui`.
- Publishing to public npmjs.org.
- Supporting Tailwind CSS v3 or React < 19.
- SSR or React Server Components (RSC) support: both `apps/ui` and `domu` are client-only SPAs, so `ThemeProvider` keeps its direct `localStorage` initialization and no RSC `"use client"` boundary split is required.
- Rewriting or redesigning existing components or theme tokens (with one narrow exception: `ConfirmDelete` drops its internal `@tanstack/react-query` `useMutation` in favor of plain React state so the package doesn't require a `QueryClientProvider`).
- Modifying the `domu` repository itself (out of scope for this repo; we document how `domu` configures and consumes `@stage/ui`).

## Anti-Goals (What Would Make This a Failure)

- Requiring consumers to configure bundler transpilation of raw `.tsx` inside `node_modules` or manually add Tailwind `@source` paths to avoid missing utility classes.
- Publishing a package whose `exports` reference unpublished `./src/` paths (which would break installs from GitHub Packages).
- Breaking `apps/ui` builds, `docker/Dockerfile.ui`, `bun run lint --deny-warnings`, `bun run format:check`, `bun run typecheck`, or unit tests.
- Leaving `packages/ui` unable to accept new shadcn components via `shadcn@latest add`.
- Publishing packages from non-`main` commits (must enforce the same `main`-ancestry guard as `ci-image.yml`).

## Constraints

- **Runtime & tooling:** Bun (`1.4.5` in `.bun-version`), TypeScript `7.0.2`, React `19.3.x`, Tailwind CSS `4.3.x`, Vite `8.4.x`, `oxlint`, `oxfmt`.
- **GitHub Packages scope rule:** GitHub Packages for `github.com/khc/stage` requires the npm package scope to match the repo owner (`@khc`). To keep `@stage/ui` in-repo and across consumer imports, CI swaps `"name"` to `"@khc/stage-ui"` during `publish-ui` before calling `bun publish`, and remote consumers install with `"@stage/ui": "npm:@khc/stage-ui@^x.y.z"`.
- **UI rules:** Follow `docs/ui-guidelines.md` (shadcn `base-nova` on `@base-ui/react`, token-based theming, self-hosted `@fontsource-variable/plus-jakarta-sans`, no third-party font fetches).
- **CI conventions:** Follow `.github/workflows/ci.yml` and `.github/workflows/ci-image.yml` (pinned action SHAs, `persist-credentials: false`, `main`-ancestry check on version tags, least-privilege permissions).

## Approaches Considered

### Approach A — Compiled `dist/` + `.d.ts` + GitHub Release Tarball

Compile ESM JS + `.d.ts` + CSS into `dist/` and attach `stage-ui-<version>.tgz` to a GitHub Release on version tags. Keeps `@stage/ui` with no scope swap, works with any bundler, but loses semver ranges and standard npm registry auth for private repos.

### Approach B — Compiled `dist/` + `.d.ts` + GitHub Packages Registry (Picked)

Compile ESM JS + `.d.ts` + CSS into `dist/` and publish to `https://npm.pkg.github.com` on version tags (swapping `"name"` to `"@khc/stage-ui"` in the CI runner), while keeping `"name": "@stage/ui"` in `packages/ui/package.json` for `"workspace:*"` inside `stage` and `"file:../stage/packages/ui"` locally in `domu`.

- **Why picked:** Unlocks standard semver installs and `.npmrc` auth for private repos in CI/Docker while preserving `@stage/ui` imports everywhere (via Bun/npm alias `"@stage/ui": "npm:@khc/stage-ui@^x.y.z"` in remote mode) and letting `packages/ui` own `@stage/ui` (`apps/ui` becomes `@stage/app`).

### Approach C — Raw TypeScript/TSX Source Exports + GitHub Release Tarball

Export `.tsx` and `.css` directly from `src/` with no build step. Fastest locally, but couples external consumers to compiling `.tsx` inside `node_modules` and matching `stage`'s TS/bundler assumptions.

## Design Decisions

### 1. Package Identity & Ownership

- **`packages/ui`:** `"name": "@stage/ui"`, `"private": false` (publishable), `"publishConfig": { "registry": "https://npm.pkg.github.com" }`, `"repository": { "type": "git", "url": "https://github.com/khc/stage.git", "directory": "packages/ui" }`, `"files": ["dist", "README.md", "LICENSE"]`. At publish time on GitHub Actions, CI rewrites `"name"` to `"@khc/stage-ui"` and `"version"` to the tag semver (`1.2.3`) in the runner workspace before running `bun publish`.
- **`apps/ui`:** Renamed from `@stage/ui` to `@stage/app` (updating root `package.json` scripts and `.github/workflows/ci.yml` filters). Adds `"@stage/ui": "workspace:*"`.

### 2. Directory Layout of `packages/ui`

```text
packages/ui/
  package.json
  tsconfig.json               # typecheck config (includes tests)
  tsconfig.build.json         # declaration emit config (src -> dist, excludes *.test.*)
  components.json             # shadcn base-nova config (aliases.ui -> @/components)
  build.ts                    # Bun build script: ESM JS + tsc .d.ts + copy CSS
  README.md                   # consumer setup guide (local file: & GitHub Packages)
  src/
    index.ts                  # root barrel (components, blocks, theme, hooks, utils)
    components/               # 38 shadcn + AI Elements primitives (+ card.test.tsx, dialog.test.tsx)
      alert.tsx
      alert-dialog.tsx
      attachment.tsx
      badge.tsx
      bubble.tsx
      button.tsx
      calendar.tsx
      card.tsx
      checkbox.tsx
      code-block.tsx
      collapsible.tsx
      dialog.tsx
      dropdown-menu.tsx
      empty.tsx
      input.tsx
      input-group.tsx
      item.tsx
      kbd.tsx
      label.tsx
      message.tsx
      message-scroller.tsx
      popover.tsx
      radio-group.tsx
      select.tsx
      separator.tsx
      sheet.tsx
      sidebar.tsx
      skeleton.tsx
      slider.tsx
      sonner.tsx
      spinner.tsx
      table.tsx
      tabs.tsx
      textarea.tsx
      toggle.tsx
      toggle-group.tsx
      tooltip.tsx
      trace.tsx
    blocks/                   # 10 hand-authored app-agnostic composed Stage blocks (+ 4 tests)
      confirm-delete.tsx
      data-table.tsx
      json-view.tsx
      markdown.tsx
      pane.tsx
      pill-select-trigger.tsx
      resizable-sheet.tsx
      search-input.tsx
      states.tsx
      surface.tsx
    theme/                    # palettes, base CSS, theme provider & controls (+ 4 tests)
      styles.css              # Tailwind v4 @source + @theme inline + status tokens + .aurora + palettes + UI font
      stage.css
      violet.css
      mono.css
      palettes.ts
      fonts.ts
      theme-provider.tsx
      theme-picker.tsx
      theme-toggle.tsx
      font-picker.tsx
      index.ts
    hooks/
      use-mobile.ts
    lib/
      utils.ts                # re-exports `cn`
    test-utils.ts             # stubLocalStorage / restoreLocalStorage for theme tests
```

**Why split `src/components/` and `src/blocks/` (our call):**

- Putting shadcn primitives directly in `src/components/` (`table.tsx`, `card.tsx`, `sidebar.tsx`, ...) matches the requested layout without a redundant `packages/ui/src/components/ui/` double-nesting, and lets `shadcn@latest add` target `@/components` directly.
- Keeping the 10 hand-authored composed blocks in `src/blocks/` preserves the clean separation between generated shadcn files (ignored by `oxlint`, matching the existing `.oxlintrc.json`) and hand-authored code (strictly linted by `oxlint --deny-warnings`).

**`ConfirmDelete` decoupling (our call):**

- `apps/ui/src/components/confirm-delete.tsx` currently uses `useMutation` from `@tanstack/react-query` solely for pending/error state. Moving it into `packages/ui/src/blocks/confirm-delete.tsx` replaces `useMutation` with plain React `useState` (same props, same UI and error/reset behavior) so `@stage/ui` does not force `@tanstack/react-query` or a `QueryClientProvider` on `domu`. `confirm-delete.test.tsx` drops the `QueryClientProvider` wrapper accordingly.

**Root barrel `Empty` collision (our call):**

- Both `components/empty.tsx` (shadcn primitive) and `blocks/states.tsx` (composed Stage block) export `Empty`. Subpath imports keep their existing names (`@stage/ui/components/empty` -> `Empty`, `@stage/ui/blocks/states` -> `Empty`, so `apps/ui` needs no symbol renames). In the root barrel `src/index.ts`, the shadcn primitive keeps `Empty` and the composed block is re-exported as `EmptyState`.

**What stays in `apps/ui`:**

- `src/components/app-sidebar.tsx` (+ test)
- `src/components/agent-trace.tsx` (+ test)
- `src/components/stage-wordmark.tsx`
- `src/features/**`, `src/router.tsx`, `src/main.tsx`
- App-specific `src/lib/*` (`api`, `queries`, `nav`, `models`, `assistant-settings`, `platform-events`, `reasoning-effort`, `select-groups`, `tool-result`) and `src/test-utils.tsx` (`renderWithApp`)
- Stage-specific CSS in `src/index.css`: `@import "tailwindcss";`, `@import "@stage/ui/theme/styles.css";`, `@fontsource/abril-fatface`, `@fontsource/material-icons/latin-400.css`, `--font-display`, `.stage-lava-drift`, and `.a2ui-themed`.

### 3. Package Exports, Tree-Shaking & CSS

`packages/ui/package.json` defines:

- `"type": "module"`
- `"sideEffects": ["./dist/theme/*.css"]`
- `"exports"` pointing strictly to `./dist/...` (never unpublished `./src/`):
  - `"."`: `{ "types": "./dist/index.d.ts", "import": "./dist/index.js" }`
  - `"./components/*"`: `{ "types": "./dist/components/*.d.ts", "import": "./dist/components/*.js" }`
  - `"./blocks/*"`: `{ "types": "./dist/blocks/*.d.ts", "import": "./dist/blocks/*.js" }`
  - `"./theme"`: `{ "types": "./dist/theme/index.d.ts", "import": "./dist/theme/index.js" }`
  - `"./theme/styles.css"`: `"./dist/theme/styles.css"`
  - `"./theme/*.css"`: `"./dist/theme/*.css"`
  - `"./hooks/*"`: `{ "types": "./dist/hooks/*.d.ts", "import": "./dist/hooks/*.js" }`
  - `"./utils"`: `{ "types": "./dist/lib/utils.d.ts", "import": "./dist/lib/utils.js" }`

**Tailwind v4 CSS (`src/theme/styles.css` -> `dist/theme/styles.css`):**

- Consumer apps keep `@import "tailwindcss";` in their own entrypoint CSS, followed by `@import "@stage/ui/theme/styles.css";`.
- `styles.css` contains (with `@import` rules first per CSS spec, then `@source`):
  - `@import "tw-animate-css";`
  - `@import "shadcn/tailwind.css";`
  - `@import "@fontsource-variable/plus-jakarta-sans";`
  - `@import "./stage.css";` (first palette — owns `:root` / `.dark` fallback)
  - `@import "./violet.css";`
  - `@import "./mono.css";`
  - `@source "..";` (resolves to `dist/` so Tailwind v4 scans all compiled JS in `components/`, `blocks/`, and `theme/` automatically, even when installed under `node_modules`)
  - `@custom-variant dark (&:is(.dark *));`
  - `@theme inline { ... }` (all palette/status/radius/sidebar/brand tokens and `--font-sans` / `--font-heading`, omitting Stage-only `--font-display`)
  - Shared `:root` / `.dark` tokens (`--radius`, `--aurora`, `--destructive`, `--success`, `--warning`), `.aurora`, and `@layer base` rules.

### 4. Dependencies & Build

- **Peer dependencies:** `react` (`^19.0.0`), `react-dom` (`^19.0.0`), `tailwindcss` (`^4.0.0`).
- **Direct dependencies:** `@base-ui/react`, `@fontsource-variable/plus-jakarta-sans`, `@shadcn/react`, `@tanstack/react-table`, `class-variance-authority`, `cn`, `date-fns`, `lucide-react`, `react-day-picker`, `react-markdown`, `remark-breaks`, `remark-gfm`, `shadcn`, `sonner`, `tw-animate-css`. (Re-export `toast` from `components/sonner.tsx` so external consumers share the same `sonner` singleton as `Toaster`.)
- **Build (`packages/ui/build.ts`):**
  1. Clean `dist/`.
  2. Compile all non-test `.ts`/`.tsx` entrypoints under `src/` with `Bun.build` (`format: "esm"`, `target: "browser"`, preserving directory structure, marking all `dependencies` and `peerDependencies` as external so nothing is bundled or duplicated).
  3. Emit `.d.ts` files into `dist/` via `tsc -p tsconfig.build.json` (`declaration: true`, `emitDeclarationOnly: true`).
  4. Copy `src/theme/*.css` to `dist/theme/`.
- **Workspace & dev integration (our call):**
  - `packages/ui/package.json` defines `"build": "bun run build.ts"` and `"typecheck": "tsc --noEmit"` (no `"prepare"` lifecycle script, so Docker `bun install --frozen-lockfile` before copying sources works cleanly).
  - Root `package.json`: `"dev:ui"` targets `@stage/app`, `"preview"` targets `@stage/app`, `"build"` runs `bun --filter @stage/ui build && bun --filter @stage/app build`; `"typecheck"` builds `@stage/ui` before running `bun --filter '*' typecheck` so `apps/ui` always resolves fresh `.d.ts` on a clean checkout.
  - `apps/ui/vite.config.ts`: during `command === "serve"` (dev server), alias `@stage/ui` subpaths to `../../packages/ui/src` with an importer-aware `@/` resolver and `resolve.dedupe: ["react", "react-dom"]` for instant HMR when editing components; during `command === "build"`, resolve the real compiled `dist/` to match what external consumers receive.
  - `docker/Dockerfile.ui`: add `COPY packages/ui/package.json ./packages/ui/package.json` before `bun install --frozen-lockfile`, add `COPY packages/ui ./packages/ui`, and run `bun --filter @stage/ui build` before `bun --filter @stage/app build`. Also add `"packages/ui/"` to `build:ui` in `scripts/affected-builds.ts`.

### 5. Linting, Formatting, Testing & Docs

- **`.oxlintrc.json`:** Extend the React + `jsx-a11y` override to `["apps/ui/**/*.{ts,tsx}", "packages/ui/**/*.{ts,tsx}"]`. Replace `apps/ui/src/components/ui/**` and `apps/ui/src/hooks/**` in `ignorePatterns` with `packages/ui/src/components/**` and `packages/ui/src/hooks/**`.
- **`.oxfmtrc.json`:** Keep `sortTailwindcss.stylesheet` pointing at `./apps/ui/src/index.css` (which imports `@stage/ui/theme/styles.css`).
- **Root `tsconfig.json`:** Add `"packages/ui"` to `exclude` alongside `"apps/ui"` (checked by its own `typecheck` script, which understands its `@/*` alias and DOM types).
- **Tests:** Move the 10 unit test files belonging to moved components/theme into `packages/ui/src/` (and update `palettes.test.ts` to read `./styles.css` and `./<id>.css` in `src/theme/`). Root `bun run test` discovers and runs tests across both `packages/ui` and `apps/ui`.
- **Docs:** Update `docs/ui-guidelines.md` to reflect that primitives, composed blocks, and themes live in `packages/ui` and `shadcn@latest add` runs from `packages/ui`. Add `packages/ui/README.md` with setup instructions for both local `file:../stage/packages/ui` and GitHub Packages (`npm:@khc/stage-ui@^x.y.z` + `.npmrc`).

### 6. CI Pipeline (GitHub Packages)

Update `.github/workflows/ci.yml` and add a reusable `.github/workflows/ci-package.yml` (mirroring `ci-image.yml`):

1. **Every PR / push to `main`:**
   - `check` (`typecheck`, `lint --deny-warnings`, `format:check`) covers `packages/ui` automatically (with `@stage/ui` built prior to `typecheck` and `unit` so `apps/ui` resolves its exports).
   - `ui-build` builds `@stage/ui`, verifies packaging via `bun pm pack --dry-run` (or packs and checks tarball contents), and then builds `@stage/app` (`apps/ui`).
2. **Release on `v[0-9]+.[0-9]+.[0-9]+` tags (after `check`, `ui-build`, `unit`, `integration` pass):**
   - New job `publish-ui` calls `.github/workflows/ci-package.yml` with `permissions: { contents: read, packages: write }`.
   - `ci-package.yml`:
     - Checks out with `fetch-depth: 0`, `persist-credentials: false`.
     - Verifies tag is on `origin/main` (`git merge-base --is-ancestor "$GITHUB_SHA" origin/main`).
     - Runs `bun install --frozen-lockfile` and `bun --filter @stage/ui build`.
     - Extracts semver version from `GITHUB_REF_NAME` (`v1.2.3` -> `1.2.3`) and temporarily rewrites `packages/ui/package.json` in the runner workspace (`"name": "@khc/stage-ui"`, `"version": "1.2.3"`).
     - Configures GitHub Packages auth (`@khc:registry=https://npm.pkg.github.com` + `GITHUB_TOKEN`) and runs `bun publish` from `packages/ui`.

## What's Left to the Builder

- Exact implementation of `packages/ui/build.ts` (including verifying whether `Bun.build` with `splitting: true` or per-file entrypoints produces cleaner tree-shakeable ESM output with `tsc` declarations).
- Exact Vite dev-mode alias configuration in `apps/ui/vite.config.ts` so subpath imports resolve cleanly without double-importing React or CSS.
- Pruning now-unused direct dependencies from `apps/ui/package.json` after verifying which packages `apps/ui` still imports directly.
- Verifying `oxfmt` Tailwind class sorting still resolves custom tokens cleanly through `@import "@stage/ui/theme/styles.css"` (adjusting `sortTailwindcss.stylesheet` if `oxfmt` does not follow package CSS imports).
- Verifying `bun pm pack` tarball contents include `dist/` (JS, `.d.ts`, CSS), `package.json`, `README.md`, and no `src/` or `*.test.*` files.
