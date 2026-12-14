# `@stage/ui` (`packages/ui`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract Stage's 38 UI primitives, 10 composed blocks, and theme system from `apps/ui` into a compiled, publishable workspace package at `packages/ui` (`@stage/ui`), rename `apps/ui` to `@stage/app`, and add a GitHub Packages CI publish workflow (`@khc/stage-ui`).

**Architecture:** `packages/ui` holds shadcn + AI Elements primitives in `src/components/`, hand-authored app-agnostic blocks in `src/blocks/`, and CSS palettes + theme controls in `src/theme/`. A Bun build script compiles ESM JS (`dist/`) with all runtime/peer deps externalized, emits `.d.ts` via `tsc`, and copies CSS (with Tailwind v4 `@source "..";`) into `dist/theme/`. `apps/ui` (`@stage/app`) consumes `@stage/ui` via `"workspace:*"` (aliasing to `src/` in Vite dev mode and built `dist/` in production), while `ci-package.yml` publishes to GitHub Packages on `v*.*.*` tags by swapping the package name to `@khc/stage-ui` in the runner.

**Tech Stack:** Bun `1.4.5`, TypeScript `7.0.2`, React `19.3.x`, Tailwind CSS `4.3.x`, Vite `8.4.x`, shadcn/ui (`base-nova` / `@base-ui/react`), TanStack Table v9, `oxlint`, `oxfmt`, GitHub Actions / GitHub Packages.

**Spec:** [2026-12-14-packages-ui-design.md](file:///Volumes/Lobo/Codex/stage/docs/superpowers/specs/2026-12-14-packages-ui-design.md)

## Global Constraints

- Bun `1.4.5` (`.bun-version`), TypeScript `7.0.2`, React `^19.0.0`, Tailwind CSS `^4.0.0`, Vite `8.4.x`.
- `packages/ui` package name is `"@stage/ui"` in-repo (`"private": false`, `"publishConfig": { "registry": "https://npm.pkg.github.com" }`, `"files": ["dist", "README.md", "LICENSE"]`); CI swaps `"name"` to `"@khc/stage-ui"` and `"version"` to the tag semver (`1.2.3`) in the runner before `bun publish`.
- `apps/ui` package name is `"@stage/app"` and depends on `"@stage/ui": "workspace:*"`.
- `packages/ui/package.json` `exports` point strictly to `./dist/...` (never unpublished `./src/` paths).
- Client-only SPA target (no SSR/RSC rewrites); `ConfirmDelete` is the one component refactored (replacing `@tanstack/react-query` `useMutation` with plain React `useState`).
- Root barrel `src/index.ts` exports shadcn `Empty` as `Empty` and `blocks/states.tsx`'s `Empty` as `EmptyState`; subpath exports keep their existing symbol names (`@stage/ui/components/empty` -> `Empty`, `@stage/ui/blocks/states` -> `Empty`).
- Self-hosted `@fontsource-variable/plus-jakarta-sans` moves to `packages/ui`; Stage-only `@fontsource/abril-fatface`, `@fontsource/material-icons`, `--font-display`, `.stage-lava-drift`, and `.a2ui-themed` stay in `apps/ui`.
- CI workflows follow `.github/workflows/ci-image.yml` conventions: pinned action SHAs, `persist-credentials: false`, `main`-ancestry check on `v*.*.*` tags, least-privilege permissions.
- All repo gates must pass: `bun run typecheck`, `bun run test`, `bun run build`, `bun run lint --deny-warnings`, `bun run format:check`.

## Review Focus

1. **Tailwind v4 `@source` class discovery in compiled `dist/`:** If `dist/theme/styles.css` omits `@source "..";` or points to the wrong directory, Tailwind v4 skips `node_modules/@stage/ui/dist/` and strips component utility classes in `apps/ui` and `domu` production builds (tested in Task 3 and verified on `apps/ui` build output in Task 4).
2. **Published tarball integrity (`exports` & `files`):** If any `package.json` export points to a missing/unpublished file or `files` leaks `src/` or `*.test.*`, installs from GitHub Packages fail or ship test artifacts (tested in Task 3 via export-target existence + `bun pm pack --dry-run` assertions).
3. **Externalized peer & runtime dependencies:** If `build.ts` bundles `react`, `react-dom`, or `@base-ui/react` into `dist/`, consumers hit duplicate React instances and broken hooks/context (tested in Task 3 by inspecting compiled JS imports).
4. **`ConfirmDelete` state transitions without `QueryClientProvider`:** Replacing `useMutation` with `useState` must preserve disabled state, pending lock, `role="alert"` error rendering, and error reset when the dialog closes, with zero TanStack Query dependency (tested in Task 2).
5. **CI publish-time package manifest rewrite:** Rewriting `packages/ui/package.json` for GitHub Packages must set `"name": "@khc/stage-ui"` and a valid semver `"version"` extracted from `vX.Y.Z`, rejecting non-semver tags so CI cannot accidentally publish under `@stage/ui` or a bogus version (tested in Task 6).

---

## File Structure Map

- **Create `packages/ui/`**:
  - `package.json`, `tsconfig.json`, `tsconfig.build.json`, `components.json`, `build.ts`, `build.test.ts`, `README.md`, `LICENSE` (copied from repo root)
  - `src/index.ts`, `src/index.test.ts`, `src/env.d.ts`, `src/test-utils.ts`
  - `src/lib/utils.ts`, `src/hooks/use-mobile.ts`
  - `src/components/*` (38 primitives + `card.test.tsx`, `dialog.test.tsx`)
  - `src/blocks/*` (10 composed blocks + `confirm-delete.test.tsx`, `json-view.test.tsx`, `markdown.test.tsx`, `states.test.tsx`)
  - `src/theme/*` (`styles.css`, `stage.css`, `violet.css`, `mono.css`, `palettes.ts`, `palettes.test.ts`, `fonts.ts`, `fonts.test.ts`, `theme-provider.tsx`, `theme-picker.tsx`, `theme-picker.test.tsx`, `theme-toggle.tsx`, `font-picker.tsx`, `font-picker.test.tsx`, `index.ts`)
- **Modify `apps/ui/`**:
  - `package.json` (rename to `@stage/app`, add `@stage/ui: workspace:*`, prune moved-only deps)
  - `vite.config.ts` (dev-only `@stage/ui` -> `../../packages/ui/src` aliases + importer-aware `@/` resolver + `resolve.dedupe`)
  - `src/index.css` (import `@stage/ui/theme/styles.css`, retain Stage-only CSS)
  - `src/main.tsx`, `src/router.tsx`, `src/components/{app-sidebar,agent-trace}.*`, `src/features/**` (update imports to `@stage/ui/...`)
  - Remove moved files and `apps/ui/components.json`
- **Modify repo tooling, Docker, docs, CI**:
  - `package.json`, `tsconfig.json`, `.oxlintrc.json`, `docker/Dockerfile.ui`, `scripts/affected-builds.ts`, `scripts/affected-builds.test.ts`, `docs/ui-guidelines.md`, `docs/operations.md`
  - `scripts/prepare-ui-publish.ts`, `scripts/prepare-ui-publish.test.ts`
  - `.github/workflows/ci.yml`, `.github/workflows/ci-package.yml`

---

### Task 1: Scaffold `packages/ui` with primitives and theme system

**Files:**

- Modify: `apps/ui/package.json` (rename `"name"` from `"@stage/ui"` to `"@stage/app"` so workspace resolution is unique immediately)
- Create: `packages/ui/package.json`
- Create: `packages/ui/tsconfig.json`
- Create: `packages/ui/tsconfig.build.json`
- Create: `packages/ui/components.json`
- Create: `packages/ui/src/lib/utils.ts`
- Create: `packages/ui/src/hooks/use-mobile.ts`
- Create: `packages/ui/src/env.d.ts`
- Create: `packages/ui/src/test-utils.ts`
- Create: `packages/ui/src/components/*.tsx` (38 primitives copied from `apps/ui/src/components/ui/` with internal imports rewritten to `@/components/*`, `@/hooks/use-mobile`, `@/theme/theme-provider`)
- Create: `packages/ui/src/components/card.test.tsx`, `packages/ui/src/components/dialog.test.tsx`
- Create: `packages/ui/src/theme/{styles.css,stage.css,violet.css,mono.css,palettes.ts,fonts.ts,theme-provider.tsx,theme-picker.tsx,theme-toggle.tsx,font-picker.tsx,index.ts}`
- Create: `packages/ui/src/theme/{palettes.test.ts,fonts.test.ts,theme-picker.test.tsx,font-picker.test.tsx}`

**Interfaces:**

- Produces:
  - `@stage/ui` workspace package (`packages/ui/package.json`) with path alias `@/* -> ./src/*`
  - All 38 primitives in `packages/ui/src/components/<name>.tsx`
  - `packages/ui/src/hooks/use-mobile.ts` exporting `useIsMobile(): boolean`
  - `packages/ui/src/lib/utils.ts` exporting `cn`
  - `packages/ui/src/theme/index.ts` exporting `ThemeProvider`, `useTheme`, `ThemePicker`, `ThemeToggle`, `FontPicker`, `palettes`, `defaultPalette`, `isPalette`, `type Palette`, `fonts`, `defaultFont`, `isFontId`, `type FontId`
  - `packages/ui/src/theme/styles.css` with `@source "..";`, `@import "tw-animate-css";`, `@import "shadcn/tailwind.css";`, `@import "@fontsource-variable/plus-jakarta-sans";`, palette imports (`stage` first), `@custom-variant dark`, `@theme inline`, `:root`/`.dark` shared tokens, `.aurora`, `@layer base`
  - `packages/ui/src/test-utils.ts` exporting `stubLocalStorage(saved?: Record<string, string>): void` and `restoreLocalStorage(): void`

- [ ] **Step 1: Rename `apps/ui` to `@stage/app` and scaffold `packages/ui` config files**

  - In `apps/ui/package.json`, change `"name": "@stage/ui"` to `"name": "@stage/app"`.
  - Create `packages/ui/package.json`:
    - `"name": "@stage/ui"`, `"version": "0.1.0"`, `"private": false`, `"type": "module"`
    - `"publishConfig": { "registry": "https://npm.pkg.github.com" }`
    - `"repository": { "type": "git", "url": "https://github.com/khc/stage.git", "directory": "packages/ui" }`
    - `"files": ["dist", "README.md", "LICENSE"]`
    - `"sideEffects": ["./dist/theme/*.css"]`
    - `"exports"` matching the spec (`"."`, `"./components/*"`, `"./blocks/*"`, `"./theme"`, `"./theme/styles.css"`, `"./theme/*.css"`, `"./hooks/*"`, `"./utils"` — all targeting `./dist/...`)
    - `"scripts"`: `"build": "bun run build.ts"`, `"typecheck": "tsc --noEmit"` (no `"prepare"` script — avoids failing during `bun install` before `build.ts` exists or in `Dockerfile.ui` before sources are copied)
    - `"peerDependencies"`: `"react": "^19.0.0"`, `"react-dom": "^19.0.0"`, `"tailwindcss": "^4.0.0"`
    - `"dependencies"`: `@base-ui/react`, `@fontsource-variable/plus-jakarta-sans`, `@shadcn/react`, `@tanstack/react-table`, `class-variance-authority`, `cn`, `date-fns`, `lucide-react`, `react-day-picker`, `react-markdown`, `remark-breaks`, `remark-gfm`, `shadcn`, `sonner`, `tw-animate-css` (matching versions from `apps/ui/package.json`)
    - `"devDependencies"`: `@types/bun`, `@types/react`, `@types/react-dom`, `react`, `react-dom`, `tailwindcss`, `typescript`
  - Create `packages/ui/tsconfig.json` (`target: "ES2023"`, `module: "ESNext"`, `moduleResolution: "bundler"`, `jsx: "react-jsx"`, `lib: ["ES2023", "DOM"]`, `types: ["bun"]`, `allowArbitraryExtensions: true`, `skipLibCheck: true`, `verbatimModuleSyntax: true`, `strict: true`, `noEmit: true`, `paths: { "@/*": ["./src/*"] }`, `include: ["src", "build.ts", "build.test.ts"]`).
  - Create `packages/ui/src/env.d.ts` containing `declare module "*.css";` so dynamic CSS imports in `fonts.ts` typecheck without `vite/client`.
  - Create `packages/ui/tsconfig.build.json` (extends `./tsconfig.json`, `declaration: true`, `emitDeclarationOnly: true`, `noEmit: false`, `outDir: "dist"`, `rootDir: "src"`, `include: ["src"]`, `exclude: ["src/**/*.test.ts", "src/**/*.test.tsx", "src/test-utils.ts"]`).
  - Create `packages/ui/components.json` copied from `apps/ui/components.json` with `tailwind.css: "src/theme/styles.css"` and `aliases.ui: "@/components"`.
  - Run `bun install` from repo root to register `@stage/ui` and `@stage/app` in the lockfile.

- [ ] **Step 2: Write the theme stylesheet & font tests in `packages/ui/src/theme/`**

  Create `packages/ui/src/theme/palettes.test.ts` and `packages/ui/src/theme/fonts.test.ts` adapted from `apps/ui/src/lib/{palettes,fonts}.test.ts` so they assert:
  - Every palette (`stage`, `violet`, `mono`) defines matching light and `.dark` tokens in `./<id>.css`, leaves `destructive|success|warning|radius` to `styles.css`, and only `stage` owns `:root`/`.dark`.
  - `./styles.css` imports `@source "..";`, imports `stage.css` first, imports every palette file, and imports `@fontsource-variable/plus-jakarta-sans`.
  - `fonts.test.ts` resolves `@fontsource-variable/${id}/index.css` via `Bun.resolveSync(\`@fontsource-variable/${id}/index.css\`, import.meta.dir)` (works with Bun workspace hoisting).

- [ ] **Step 3: Run the new theme tests to verify they fail before files exist**

  Run: `bun test packages/ui/src/theme/`
  Expected: FAIL (missing `./palettes`, `./fonts`, `./styles.css`).

- [ ] **Step 4: Populate `packages/ui/src/{lib,hooks,components,theme}` and `src/test-utils.ts`**

  - Create `packages/ui/src/lib/utils.ts` (`export { cn } from "cn";`), copy `apps/ui/src/hooks/use-mobile.ts` to `packages/ui/src/hooks/use-mobile.ts`, and create `packages/ui/src/test-utils.ts` with `stubLocalStorage` and `restoreLocalStorage`.
  - Copy all 38 primitive files + `card.test.tsx` + `dialog.test.tsx` from `apps/ui/src/components/ui/` into `packages/ui/src/components/`, rewriting internal imports:
    - `@/components/ui/<x>` -> `@/components/<x>`
    - `@/components/theme-provider` (in `sonner.tsx`) -> `@/theme/theme-provider`, and re-export `toast` from `sonner` in `packages/ui/src/components/sonner.tsx` so consumers share the same `sonner` singleton as `Toaster`
  - Copy `apps/ui/src/themes/{stage,violet,mono}.css` into `packages/ui/src/theme/`.
  - Create `packages/ui/src/theme/styles.css` from `apps/ui/src/index.css`:
    - Place all `@import` lines first (valid CSS order): `@import "tw-animate-css";`, `@import "shadcn/tailwind.css";`, `@import "@fontsource-variable/plus-jakarta-sans";`, `@import "./stage.css";`, `@import "./violet.css";`, `@import "./mono.css";`, followed immediately by `@source "..";`.
    - Keep `@custom-variant dark`, `@theme inline` (all tokens except `--font-display`), `:root`/`.dark` shared tokens, `.aurora`, and `@layer base`.
    - Omit `@import "tailwindcss";`, `@fontsource/abril-fatface`, `@fontsource/material-icons/latin-400.css`, `--font-display`, `.stage-lava-drift`, and `.a2ui-themed`.
  - Copy `palettes.ts`, `fonts.ts`, `theme-provider.tsx`, `theme-picker.tsx`, `theme-toggle.tsx`, `font-picker.tsx`, `theme-picker.test.tsx`, `font-picker.test.tsx` into `packages/ui/src/theme/`, rewriting their internal imports to relative/package paths (`./palettes`, `./fonts`, `./theme-provider`, `@/components/button`, `@/components/dropdown-menu`, `@/test-utils`). In `fonts.ts`, annotate `load: (): Promise<unknown> => import("@fontsource-variable/plus-jakarta-sans/index.css")` so `dist/theme/fonts.d.ts` does not leak a CSS module type to consumers.
  - Create `packages/ui/src/theme/index.ts` re-exporting `palettes`, `fonts`, `theme-provider`, `theme-picker`, `theme-toggle`, and `font-picker`.

- [ ] **Step 5: Run tests and typecheck for `packages/ui`**

  Run: `bun test packages/ui && bun --filter @stage/ui typecheck`
  Expected: All 6 test files in `packages/ui` pass; `tsc --noEmit` exits 0.

- [ ] **Step 6: Commit**

  ```bash
  git add apps/ui/package.json bun.lock packages/ui
  git commit -m "feat(ui): scaffold packages/ui with primitives and theme system"
  ```

---

### Task 2: Move composed blocks into `packages/ui/src/blocks/` (decoupling `ConfirmDelete`) and add root barrel

**Files:**

- Create: `packages/ui/src/blocks/{confirm-delete,data-table,json-view,markdown,pane,pill-select-trigger,resizable-sheet,search-input,states,surface}.tsx`
- Create: `packages/ui/src/blocks/{confirm-delete,json-view,markdown,states}.test.tsx`
- Create: `packages/ui/src/index.ts`
- Create: `packages/ui/src/index.test.ts`

**Interfaces:**

- Consumes: Task 1's `@/components/*`, `@/theme`, `@/hooks/use-mobile`, `@/lib/utils`.
- Produces:
  - 10 blocks in `packages/ui/src/blocks/*.tsx` preserving all existing exported symbol names and prop types (including `ConfirmDelete` with identical props, no `QueryClientProvider` requirement)
  - `packages/ui/src/index.ts` re-exporting all 38 components, all 10 blocks (`Empty` from `blocks/states.tsx` aliased as `EmptyState` so `components/empty.tsx` keeps `Empty`), `theme`, `useIsMobile`, and `cn`

- [ ] **Step 1: Write failing tests for decoupled `ConfirmDelete` and root barrel exports**

  - Create `packages/ui/src/blocks/confirm-delete.test.tsx` rendering `<ConfirmDelete>` directly **without** `QueryClientProvider`:
    - Verifies disabled trigger renders `disabled=""` and enabled trigger does not.
    - Tests the state-transition helper (or component action flow) for: `runConfirmDelete` / rejection sets error text, prevents re-entry while pending, and closing resets error state. (Extract a tiny testable state reducer or hook logic if needed, or test both static markup and the async state transition directly.)
  - Create `packages/ui/src/index.test.ts`:
    - Imports `{ Card, Table, Sidebar, Empty, EmptyState, SortHeader, TablePagination, ConfirmDelete, ThemeProvider, Toaster, toast, useIsMobile, cn }` from `./index`.
    - Imports `{ Empty as PrimitiveEmpty }` from `./components/empty` and `{ Empty as StateEmpty }` from `./blocks/states`.
    - Asserts `Empty === PrimitiveEmpty`, `EmptyState === StateEmpty`, and `Empty !== EmptyState`.
    - Asserts all named symbols are defined functions/values.

- [ ] **Step 2: Run the new tests to verify they fail**

  Run: `bun test packages/ui/src/blocks/confirm-delete.test.tsx packages/ui/src/index.test.ts`
  Expected: FAIL (files do not exist yet).

- [ ] **Step 3: Move the 10 blocks into `packages/ui/src/blocks/` and refactor `ConfirmDelete`**

  - Copy `surface.tsx`, `states.tsx`, `data-table.tsx`, `pane.tsx`, `search-input.tsx`, `resizable-sheet.tsx`, `json-view.tsx`, `markdown.tsx`, `pill-select-trigger.tsx` and tests (`states.test.tsx`, `json-view.test.tsx`, `markdown.test.tsx`) from `apps/ui/src/components/` to `packages/ui/src/blocks/`.
  - Rewrite their internal imports:
    - `@/components/ui/<x>` -> `@/components/<x>`
    - `@/components/<block>` (e.g. `surface`, `states`) -> `./<block>`
    - `@/lib/utils` stays `@/lib/utils`
  - Implement `packages/ui/src/blocks/confirm-delete.tsx` with the exact same props as `apps/ui/src/components/confirm-delete.tsx`, replacing `useMutation` with plain React `useState` (`pending: boolean`, `error: string | null`):
    - Clicking Delete guards against re-entry when `pending` is true, sets `pending = true` and `error = null`, awaits `remove()`, then on success closes the dialog (`setOpen(false)`) and calls `onDeleted()`, on failure captures `err instanceof Error ? err.message : String(err)` in `error` (rendered with `role={error !== null ? "alert" : undefined}` and `{error !== null ? error : question}` so even `new Error("")` preserves alert semantics), and clears `pending = false` in `finally`.
    - Closing the dialog (`onOpenChange(false)`) clears `error`.
  - Create `packages/ui/src/index.ts` re-exporting all 38 files in `./components/*`, all 9 non-colliding files in `./blocks/*`, explicit named exports from `./blocks/states` (`Loading`, `ErrorBox`, `Empty as EmptyState`, `CopyButton`, `IdLine`, `IdBadge`, `Overline`, and any other exported helpers from `states.tsx`), `./theme`, `./hooks/use-mobile`, and `./lib/utils`.

- [ ] **Step 4: Run all `packages/ui` tests and typecheck**

  Run: `bun test packages/ui && bun --filter @stage/ui typecheck`
  Expected: All 11 test files in `packages/ui` pass; `tsc --noEmit` exits 0.

- [ ] **Step 5: Commit**

  ```bash
  git add packages/ui/src/blocks packages/ui/src/index.ts packages/ui/src/index.test.ts
  git commit -m "feat(ui): add composed blocks and root barrel to packages/ui"
  ```

---

### Task 3: Add `packages/ui` build pipeline, packaging verification tests, and consumer README

**Files:**

- Create: `packages/ui/build.ts`
- Create: `packages/ui/build.test.ts`
- Create: `packages/ui/README.md`
- Create: `packages/ui/LICENSE` (copied from repo root `LICENSE` so `bun pm pack` includes it)

**Interfaces:**

- Consumes: Task 1 & Task 2's `packages/ui/src/**`, `packages/ui/package.json`, `packages/ui/tsconfig.build.json`.
- Produces:
  - `bun --filter @stage/ui build` producing `packages/ui/dist/` with ESM `.js`, `.d.ts`, and `dist/theme/*.css`
  - Verified `package.json` `exports` resolving cleanly against `dist/` and clean `bun pm pack` tarball

- [ ] **Step 1: Write failing build & packaging verification tests in `packages/ui/build.test.ts`**

  Keep `build.test.ts` strictly **read-only** against pre-built `dist/` (never deletes or rebuilds `dist/` inside a test, so concurrent `bun run test` never races `apps/ui` tests):
  1. `dist/` contains `index.js`, `index.d.ts`, `components/table.js`, `components/card.js`, `components/sidebar.js`, `blocks/data-table.js`, `blocks/confirm-delete.js`, `theme/index.js`, `theme/styles.css`, `theme/stage.css`, `theme/violet.css`, `theme/mono.css`, `hooks/use-mobile.js`, `lib/utils.js` and matching `.d.ts` files.
  2. Every concrete file target in `package.json` `exports` (and glob patterns expanded against `src/`) exists in `dist/` and none references `./src/`.
  3. Zero `.d.ts` files in `dist/` contain `@/` specifiers (`from "@/` or `import("@/`) or CSS module types (`@fontsource-variable/.../index.css`).
  4. `dist/theme/styles.css` places `@import` rules before `@source "..";`, includes `@import "./stage.css";` and `@import "@fontsource-variable/plus-jakarta-sans";`.
  5. Compiled JS in `dist/components/card.js` and `dist/components/sidebar.js` keeps external bare imports (`react`, `@base-ui/react`, `lucide-react`) and does not inline React or `@base-ui/react` internals, and `dist/blocks/confirm-delete.js` has no reference to `@tanstack/react-query`.
  6. Cross-entrypoint context check: `renderToStaticMarkup` importing `ThemeProvider` from `./dist/theme/index.js` and `Toaster` from `./dist/components/sonner.js` succeeds without throwing `"useTheme must be used within a ThemeProvider"` (verifying `splitting: true` shares `ThemeProviderContext`).
  7. `bun pm pack --dry-run` (run with `cwd: import.meta.dir`) lists `dist/index.js`, `dist/index.d.ts`, `dist/theme/styles.css`, `package.json`, `README.md`, `LICENSE` and includes zero `src/` or `*.test.*` paths.

- [ ] **Step 2: Run `build.test.ts` to verify it fails before `build.ts` exists**

  Run: `bun test packages/ui/build.test.ts`
  Expected: FAIL (`dist/` does not exist).

- [ ] **Step 3: Implement `packages/ui/build.ts`, copy `LICENSE`, and write `packages/ui/README.md`**

  - Implement `packages/ui/build.ts` (anchoring all paths and subprocess `cwd` to `import.meta.dir`, avoiding `await` inside loops so `oxlint --deny-warnings` stays clean):
    1. Remove `dist/` (`rmSync(distDir, { recursive: true, force: true })`).
    2. Collect all `.ts`/`.tsx` entrypoints in `src/` excluding `*.test.ts`, `*.test.tsx`, `*.d.ts`, and `test-utils.ts` using `new Bun.Glob("**/*.{ts,tsx}")`.
    3. Read `dependencies` and `peerDependencies` keys from `package.json` and pass them as `external` (`[...deps, ...deps.map(d => \`${d}/*\`), "react/jsx-runtime"]`).
    4. Run `Bun.build({ entrypoints, root: srcDir, outdir: distDir, tsconfig: join(pkgDir, "tsconfig.build.json"), format: "esm", target: "browser", splitting: true, external })` and throw on `!result.success`.
    5. Run `tsc -p tsconfig.build.json` (`Bun.spawnSync` with `cwd: pkgDir`, invoking local `tsc` via `bunx` or resolved `node_modules/.bin/tsc`) to emit `.d.ts` files into `dist/`; exit non-zero on failure.
    6. Rewrite any `@/` specifiers in emitted `dist/**/*.d.ts` files — matching both `from "@/..."` and inline `import("@/...")` — to relative `.js` paths (prepending `"./"` when `path.relative` does not start with `"."`, and resolving directory targets like `@/theme` to `.../theme/index.js`).
    7. Copy `src/theme/*.css` to `dist/theme/`.
  - Copy root `LICENSE` to `packages/ui/LICENSE`.
  - Write `packages/ui/README.md` covering:
    - Local cross-repo install in `domu`: run `bun --filter @stage/ui build` in `stage`, then add `"@stage/ui": "file:../stage/packages/ui"` in `domu/package.json`
    - Remote install from GitHub Packages: `.npmrc` with `@khc:registry=https://npm.pkg.github.com` + auth token, and `"@stage/ui": "npm:@khc/stage-ui@^x.y.z"`
    - Tailwind v4 CSS setup: `@import "tailwindcss";` followed by `@import "@stage/ui/theme/styles.css";`
    - Example imports (`@stage/ui`, `@stage/ui/components/table`, `@stage/ui/blocks/data-table`, `@stage/ui/theme`, `toast` from `@stage/ui/components/sonner`) and `ThemeProvider` usage.

- [ ] **Step 4: Build `packages/ui` and run `build.test.ts` + full `packages/ui` checks**

  Run: `bun --filter @stage/ui build && bun test packages/ui && bun --filter @stage/ui typecheck`
  Expected: Build succeeds; all tests in `packages/ui` (including `build.test.ts` and zero `@/` leaks in `.d.ts`) pass; typecheck exits 0.

- [ ] **Step 5: Commit**

  ```bash
  git add packages/ui/build.ts packages/ui/build.test.ts packages/ui/README.md packages/ui/LICENSE packages/ui/src
  git commit -m "feat(ui): add ESM+dts build script, pack tests, and README for @stage/ui"
  ```

---

### Task 4: Migrate `apps/ui` (`@stage/app`) to consume `@stage/ui`

**Files:**

- Modify: `apps/ui/package.json`
- Modify: `apps/ui/vite.config.ts`
- Modify: `apps/ui/src/index.css`
- Modify: `apps/ui/src/main.tsx`, `apps/ui/src/router.tsx`, `apps/ui/src/components/app-sidebar.tsx`, `apps/ui/src/components/app-sidebar.test.tsx`, `apps/ui/src/components/agent-trace.tsx`, `apps/ui/src/components/agent-trace.test.tsx`, `apps/ui/src/features/**/*.{ts,tsx}`
- Delete: `apps/ui/components.json`, `apps/ui/src/components/ui/**`, `apps/ui/src/components/{confirm-delete,data-table,font-picker,json-view,markdown,pane,pill-select-trigger,resizable-sheet,search-input,states,surface,theme-picker,theme-provider,theme-toggle}.{tsx,test.tsx}`, `apps/ui/src/themes/**`, `apps/ui/src/hooks/use-mobile.ts`, `apps/ui/src/lib/{palettes,fonts,utils}.{ts,test.ts}`

**Interfaces:**

- Consumes: Task 1–3's `@stage/ui` exports (`@stage/ui/components/*`, `@stage/ui/blocks/*`, `@stage/ui/theme`, `@stage/ui/theme/styles.css`, `@stage/ui/hooks/use-mobile`, `@stage/ui/utils`).
- Produces: `apps/ui` (`@stage/app`) cleanly built and tested against `@stage/ui` with zero duplicate UI primitives/blocks/themes.

- [ ] **Step 1: Add `"@stage/ui": "workspace:*"` to `apps/ui/package.json` and prune moved-only deps**

  - Add `"@stage/ui": "workspace:*"` to `apps/ui/package.json` `dependencies`.
  - Remove dependencies only used inside `packages/ui`: `@base-ui/react`, `@fontsource-variable/plus-jakarta-sans`, `@shadcn/react`, `class-variance-authority`, `react-day-picker`, `react-markdown`, `remark-breaks`, `remark-gfm`, `shadcn`, `tw-animate-css`.
  - Run `bun install` from repo root.

- [ ] **Step 2: Rewrite imports across `apps/ui/src/**`, simplify `apps/ui/src/index.css`, and delete moved files**

  - Update all imports in `apps/ui/src/`:
    - `@/components/ui/<name>` -> `@stage/ui/components/<name>`
    - `@/components/{confirm-delete,data-table,json-view,markdown,pane,pill-select-trigger,resizable-sheet,search-input,states,surface}` -> `@stage/ui/blocks/<name>`
    - `@/components/{theme-provider,theme-picker,theme-toggle,font-picker}` and `@/lib/{palettes,fonts}` -> `@stage/ui/theme`
    - `@/hooks/use-mobile` -> `@stage/ui/hooks/use-mobile`
    - `@/lib/utils` -> `@stage/ui/utils`
  - Update `apps/ui/src/index.css` so it starts with:
    ```css
    @import "tailwindcss";
    @import "@stage/ui/theme/styles.css";
    @import "@fontsource/abril-fatface";
    /* The A2UI Icon component draws its names as ligatures of this font, which loads only when one is shown. */
    @import "@fontsource/material-icons/latin-400.css";

    @theme inline {
      --font-display: "Abril Fatface", serif;
    }
    ```
    followed only by `.stage-lava-drift`, `@keyframes stage-lava-drift`, and `.a2ui-themed` rules.
  - Delete the moved files from `apps/ui/src/` and delete `apps/ui/components.json`.
  - Also clean up `apps/ui/src/test-utils.tsx` if `stubLocalStorage`/`restoreLocalStorage` are no longer used in `apps/ui` (check with grep first; keep if `app-sidebar.test.tsx` or another `apps/ui` test uses them!).

- [ ] **Step 3: Configure dev-only source resolution in `apps/ui/vite.config.ts`**

  - In `defineConfig(({ command, mode }) => ...)`, set `resolve.dedupe: ["react", "react-dom"]`.
  - When `command === "serve"`, add:
    1. A small Vite plugin (`enforce: "pre"`) whose `resolveId(source, importer)` resolves `@/...` against `packages/ui/src` when `importer` is inside `packages/ui/src` and against `apps/ui/src` otherwise (preventing `packages/ui/src`'s internal `@/` imports from resolving against `apps/ui/src`).
    2. Ordered array aliases (most-specific first, exact/regex `{ find, replacement }`) mapping `@stage/ui/theme/styles.css`, `@stage/ui/theme/*.css`, `@stage/ui/theme`, `@stage/ui/components/*`, `@stage/ui/blocks/*`, `@stage/ui/hooks/*`, `@stage/ui/utils` (`src/lib/utils.ts`), and exact `@stage/ui` (`src/index.ts`) to `../../packages/ui/src/...`.
  - When `command === "build"`, keep only the `apps/ui` `@` alias so Vite bundles the real compiled `dist/`.

- [ ] **Step 4: Verify `apps/ui` typecheck, unit tests, production build, and dev-server module transform**

  - Run: `bun --filter @stage/ui build && bun --filter @stage/app typecheck && bun test apps/ui && bun --filter @stage/app build`
  - Verify built CSS in `apps/ui/dist/assets/*.css` includes utility classes originating from `@stage/ui` components (e.g. `grep -q "card-footer" apps/ui/dist/assets/*.css && grep -q "sidebar-width" apps/ui/dist/assets/*.css`).
  - Run a quick Vite dev-mode smoke check (`createServer` in `apps/ui` transforming `/src/main.tsx` and `/src/router.tsx` via `server.transformRequest` and closing) to verify the `command === "serve"` `@stage/ui` + importer-aware `@/` resolution works without errors.
  - Expected: All commands exit 0 and CSS contains `@stage/ui` component utilities.

- [ ] **Step 5: Commit**

  ```bash
  git add apps/ui bun.lock
  git commit -m "refactor(app): consume @stage/ui from packages/ui and remove duplicates"
  ```

---

### Task 5: Update repo scripts, linting, formatting, Docker, and UI guidelines

**Files:**

- Modify: `package.json`
- Modify: `tsconfig.json`
- Modify: `.oxlintrc.json`
- Modify: `.oxfmtrc.json` (only if `oxfmt` Tailwind sorting needs an adjustment — verify first)
- Modify: `docker/Dockerfile.ui`
- Modify: `scripts/affected-builds.ts`
- Modify: `scripts/affected-builds.test.ts`
- Modify: `docs/ui-guidelines.md`
- Modify: `docs/operations.md`

**Interfaces:**

- Consumes: Task 1–4's `@stage/ui` and `@stage/app` workspace packages.
- Produces: All repo-wide commands (`bun run typecheck`, `bun run test`, `bun run build`, `bun run lint --deny-warnings`, `bun run format:check`) green on a clean build, updated `Dockerfile.ui`, and accurate `docs/ui-guidelines.md`.

- [ ] **Step 1: Update root `package.json` and `tsconfig.json`**

  - In root `package.json`:
    - `"dev:ui": "bun --filter @stage/app dev"`
    - `"build": "bun --filter @stage/ui build && bun --filter @stage/app build"`
    - `"preview": "bun --filter @stage/app preview"`
    - `"typecheck": "bun --filter @stage/ui build && bun check scripts && bun --filter '*' typecheck"`
  - In root `tsconfig.json`:
    - Update `"exclude"` from `["apps/ui", "node_modules"]` to `["apps/ui", "packages/ui", "node_modules"]`.

- [ ] **Step 2: Update `.oxlintrc.json` and check `.oxfmtrc.json`**

  - In `.oxlintrc.json`:
    - Change React override `"files"` to `["apps/ui/**/*.{ts,tsx}", "packages/ui/**/*.{ts,tsx}"]`.
    - Change `ignorePatterns` entries `"apps/ui/src/components/ui/**"` and `"apps/ui/src/hooks/**"` to `"packages/ui/src/components/**"` and `"packages/ui/src/hooks/**"`.
  - Run `bun run lint --deny-warnings` and `bun run format:check` (fixing any formatting diffs with `bun run format`; if `oxfmt` cannot follow `@import "@stage/ui/theme/styles.css"` for Tailwind class sorting, point `sortTailwindcss.stylesheet` or verify how `oxfmt` resolves it).

- [ ] **Step 3: Update `docker/Dockerfile.ui`, `scripts/affected-builds.ts`, `docs/ui-guidelines.md`, and `docs/operations.md`**

  - In `docker/Dockerfile.ui`:
    - Add `COPY packages/ui/package.json ./packages/ui/package.json` alongside the other `packages/*/package.json` lines before `RUN bun install --frozen-lockfile`.
    - Add `COPY packages/ui ./packages/ui` before building.
    - Change build command to `RUN bun --filter @stage/ui build && bun --filter @stage/app build`.
  - In `scripts/affected-builds.ts`:
    - Add `"packages/ui/"` to `build:ui`'s `inputs` list so `task build:affected` rebuilds the UI image when `packages/ui` changes, and add a test case in `scripts/affected-builds.test.ts`.
  - In `docs/ui-guidelines.md`:
    - Update references to `src/components/ui/`, `src/themes/`, `src/lib/palettes.ts`, `src/lib/fonts.ts`, and `bunx --bun shadcn@latest add <name>` to reflect that shared primitives (`components/`), composed blocks (`blocks/`), and themes (`theme/`) now live in `packages/ui` (`@stage/ui`), while app-specific screens and components live in `apps/ui` (`@stage/app`).
  - In `docs/operations.md`:
    - Update the `ui build` reference (`bun run --filter @stage/ui build` -> `@stage/app`).

- [ ] **Step 4: Run full repo verification suite**

  Run: `bun run typecheck && bun run test && bun run build && bun run lint --deny-warnings && bun run format:check`
  Expected: Every command exits 0 with zero errors or warnings.

- [ ] **Step 5: Commit**

  ```bash
  git add package.json tsconfig.json .oxlintrc.json .oxfmtrc.json docker/Dockerfile.ui scripts/affected-builds.ts scripts/affected-builds.test.ts docs/ui-guidelines.md docs/operations.md
  git commit -m "chore: wire @stage/ui and @stage/app across scripts, lint, Docker, and docs"
  ```

---

### Task 6: Add GitHub Packages publish workflow and manifest-prep script

**Files:**

- Create: `scripts/prepare-ui-publish.ts`
- Create: `scripts/prepare-ui-publish.test.ts`
- Create: `.github/workflows/ci-package.yml`
- Modify: `.github/workflows/ci.yml`

**Interfaces:**

- Consumes: Task 3's `packages/ui/package.json` and `bun --filter @stage/ui build`.
- Produces:
  - `scripts/prepare-ui-publish.ts` exporting `preparePublishManifest(pkg: Record<string, unknown>, tag: string, publishName?: string): Record<string, unknown>` and a CLI entrypoint `bun scripts/prepare-ui-publish.ts <tag> [packageJsonPath]`
  - `.github/workflows/ci-package.yml` reusable workflow publishing `@khc/stage-ui` to `https://npm.pkg.github.com`
  - `.github/workflows/ci.yml` building `@stage/ui` for checks/tests/ui-build and invoking `ci-package.yml` in a new `publish-ui` job on `v[0-9]+.[0-9]+.[0-9]+` tags

- [ ] **Step 1: Write failing unit tests in `scripts/prepare-ui-publish.test.ts`**

  ```ts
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

  test("rejects non-semver tags", () => {
    expect(() => preparePublishManifest({ name: "@stage/ui", version: "0.1.0" }, "main")).toThrow();
    expect(() => preparePublishManifest({ name: "@stage/ui", version: "0.1.0" }, "v1.2")).toThrow();
  });
  ```

- [ ] **Step 2: Run the test to verify it fails**

  Run: `bun test scripts/prepare-ui-publish.test.ts`
  Expected: FAIL (`./prepare-ui-publish` not found).

- [ ] **Step 3: Implement `scripts/prepare-ui-publish.ts`**

  - Export `preparePublishManifest(pkg: Record<string, unknown>, tag: string, publishName = "@khc/stage-ui"): Record<string, unknown>`:
    - Matches `/^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/` on `tag`; throws an `Error` if it does not match.
    - Returns `{ ...pkg, name: publishName, version: match[1] }`.
  - When executed directly (`import.meta.main`), reads `process.argv[2]` (`tag`), `process.argv[3] ?? "packages/ui/package.json"`, and optional `process.argv[4]` (`publishName`, defaulting to `"@khc/stage-ui"`), updating the file in place with 2-space JSON + trailing newline.

- [ ] **Step 4: Create `.github/workflows/ci-package.yml` and update `.github/workflows/ci.yml`**

  - Create `.github/workflows/ci-package.yml` mirroring `.github/workflows/ci-image.yml`:
    - `on: workflow_call` with inputs `package_dir` (default `"packages/ui"`), `publish_name` (default `"@khc/stage-ui"`).
    - `permissions: { contents: read }` at workflow level, `permissions: { contents: read, packages: write }` on the `publish` job.
    - Pass `PACKAGE_DIR: ${{ inputs.package_dir }}` and `PUBLISH_NAME: ${{ inputs.publish_name }}` via job `env:` (never interpolate `${{ inputs.* }}` directly in `run:`).
    - Steps (using exact same pinned action SHAs from `ci.yml` / `ci-image.yml`):
      1. Checkout (`fetch-depth: 0`, `persist-credentials: false`).
      2. Check tag is on `origin/main` (`git merge-base --is-ancestor "$GITHUB_SHA" origin/main`).
      3. Setup Bun (`bun-version-file: .bun-version`).
      4. `bun install --frozen-lockfile`.
      5. `bun --cwd "$PACKAGE_DIR" run build`.
      6. `bun scripts/prepare-ui-publish.ts "$GITHUB_REF_NAME" "$PACKAGE_DIR/package.json" "$PUBLISH_NAME"`.
      7. Derive scope from `PUBLISH_NAME` (`SCOPE="${PUBLISH_NAME%%/*}"`), write `~/.npmrc` with `${SCOPE}:registry=https://npm.pkg.github.com` and `//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}` (using `NODE_AUTH_TOKEN: ${{ secrets.GITHUB_TOKEN }}`), and run `bun publish` from `"$PACKAGE_DIR"`.
  - Update `.github/workflows/ci.yml`:
    - In `check`: add a step `bun --filter @stage/ui build` before `Check` so `format:check` (`.oxfmtrc.json` Tailwind stylesheet resolving `@stage/ui/theme/styles.css`) and `lint` (`import/*` rules) resolve `packages/ui/dist/` cleanly on a fresh checkout.
    - In `ui-build`: build `@stage/ui`, run `bun pm pack --dry-run` (and `bun publish --dry-run` to validate manifest/tarball handling) inside `packages/ui`, then run `bun run --filter @stage/app build`.
    - In `unit`: run `bun --filter @stage/ui build` before `bun run test` so `apps/ui` unit tests resolve `@stage/ui`'s `dist/` exports on a clean runner.
    - Add `publish-ui` job alongside `images` (`needs: [check, ui-build, unit, integration]`, `if: github.ref_type == 'tag'`, `uses: ./.github/workflows/ci-package.yml`, `permissions: { contents: read, packages: write }`).

- [ ] **Step 5: Run full verification suite**

  Run: `bun test scripts/prepare-ui-publish.test.ts && bun run typecheck && bun run test && bun run build && bun run lint --deny-warnings && bun run format:check`
  Expected: All checks and tests pass with exit code 0.

- [ ] **Step 6: Commit**

  ```bash
  git add scripts/prepare-ui-publish.ts scripts/prepare-ui-publish.test.ts .github/workflows/ci.yml .github/workflows/ci-package.yml
  git commit -m "ci: publish @khc/stage-ui to GitHub Packages on version tags"
  ```
