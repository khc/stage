# `@stage/ui`

Stage's shared React UI primitives (`base-nova` shadcn + AI Elements), composed UI blocks, and Tailwind v4 theme system (`stage`, `violet`, and `mono` palettes).

## Peer Requirements

- React `^19.0.0` (`react`, `react-dom`)
- Tailwind CSS `^4.0.0`
- Client-side SPA runtime (no SSR/RSC)

## Installation

### Local cross-repo development (`file:`)

First build the package inside the `stage` repository:

```bash
bun --filter @stage/ui build
```

Then point your consumer's `package.json` (e.g. `domu/package.json`) at the local folder:

```json
{
  "dependencies": {
    "@stage/ui": "file:../stage/packages/ui"
  }
}
```

Re-run `bun --filter @stage/ui build` in `stage` after editing `packages/ui/src/`.

### Remote install via GitHub Packages

Published releases are pushed to GitHub Packages under `@khc/stage-ui` (matching the `github.com/khc/stage` repo owner). Map the `@khc` scope in your consumer's `.npmrc`:

```ini
@khc:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

Then install using a package alias so your imports stay `@stage/ui/...` across local and CI environments:

```json
{
  "dependencies": {
    "@stage/ui": "npm:@khc/stage-ui@^1.0.0"
  }
}
```

## Tailwind v4 Theme Setup

Import `@stage/ui/theme/styles.css` right after `@import "tailwindcss";` in your app's CSS entrypoint:

```css
@import "tailwindcss";
@import "@stage/ui/theme/styles.css";
```

`styles.css` includes Tailwind v4 `@source "..";` so utility classes used by `@stage/ui` components are discovered automatically without extra Tailwind config. It also bundles the self-hosted `Plus Jakarta Sans` UI font and the `stage` (default), `violet`, and `mono` palettes.

## Usage

Wrap your root app with `ThemeProvider` and `TooltipProvider`:

```tsx
import { Toaster, toast } from "@stage/ui/components/sonner";
import { TooltipProvider } from "@stage/ui/components/tooltip";
import { ThemeProvider } from "@stage/ui/theme";
```

Import components via subpaths (preferred for tree-shaking) or the root barrel:

```tsx
import { SortHeader, TablePagination, features } from "@stage/ui/blocks/data-table";
import { Empty, ErrorBox, Loading } from "@stage/ui/blocks/states";
import { Card, CardContent, CardHeader, CardTitle } from "@stage/ui/components/card";
import { Sidebar, SidebarProvider } from "@stage/ui/components/sidebar";
import { Table, TableBody, TableCell, TableRow } from "@stage/ui/components/table";
import { ThemePicker, ThemeToggle } from "@stage/ui/theme";
```

Note: in the root barrel (`@stage/ui`), the shadcn primitive is exported as `Empty` and the composed state block from `@stage/ui/blocks/states` is exported as `EmptyState`. `CardBlock` is the same way for the Card block (`Card` in `@stage/ui/blocks/card`), which would otherwise collide with the primitive `Card`. Always import `toast` from `@stage/ui/components/sonner` (or `@stage/ui`) so toasts share the same singleton as `Toaster`.

## Adding shadcn Components

Run the shadcn CLI directly inside `packages/ui`:

```bash
cd packages/ui
bunx --bun shadcn@latest add <component>
```
