# UI/UX build rules

Rules for building and changing `apps/ui`. They record how the UI is built after the AI Elements rebuild, so a new screen looks and behaves like the existing ones. When a rule and the code disagree, fix whichever is wrong in the same change.

## Stack

- React SPA on Vite, TanStack Router and Query, Tailwind 4, shadcn/ui (`base-nova`, built on `@base-ui/react`, not Radix) and lucide icons.
- Add a shadcn component with `bunx --bun shadcn@latest add <name>` from `packages/ui`. The CLI asks before overwriting; it reformats existing files but does not change behavior, so check `git diff -w` after it runs.
- shadcn files in `packages/ui/src/components/` are generated. Edit them only for a fix every screen needs, and say so in the commit.
- Do not add another component or table library. Use what is in `packages/ui/src/components/` (`@stage/ui/components/*`) before writing markup by hand.

## Where things live

| What                             | Where                                                                                                                                                                                                                                                |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| shadcn & AI Elements primitives  | `packages/ui/src/components/` (`@stage/ui/components/*`)                                                                                                                                                                                             |
| Shared app-agnostic blocks       | `packages/ui/src/blocks/` (`@stage/ui/blocks/*`: `states.tsx`, `data-table.tsx`, `search-input.tsx`, `pane.tsx`, `surface.tsx`, `card.tsx`, `confirm-delete.tsx`, `resizable-sheet.tsx`, `json-view.tsx`, `markdown.tsx`, `pill-select-trigger.tsx`) |
| Component stories                | `apps/storybook` (`bun run storybook`, port 6006): one `*.stories.tsx` per component or block in `stories/`, rendered with the app's theme and fonts; add a story when you add or change a component or block                                        |
| Theme palettes, fonts & controls | `packages/ui/src/theme/` (`@stage/ui/theme`, `@stage/ui/theme/styles.css`)                                                                                                                                                                           |
| Stage-specific shared UI         | `apps/ui/src/components/` (`app-sidebar.tsx`, `agent-trace.tsx`, `stage-wordmark.tsx`)                                                                                                                                                               |
| A screen and its parts           | `apps/ui/src/features/<feature>/`, files named in kebab-case                                                                                                                                                                                         |
| Route tree, shell, Overview      | `apps/ui/src/router.tsx`                                                                                                                                                                                                                             |
| API client and types             | `apps/ui/src/lib/api.ts` (types come from the service through Eden; do not retype them)                                                                                                                                                              |
| Server state                     | `apps/ui/src/lib/queries.ts` and TanStack Query                                                                                                                                                                                                      |

A component used by two features moves to `apps/ui/src/components/` (or `packages/ui/src/blocks/` if app-agnostic). Tests sit next to the file and end in `.test.ts(x)`.

## Layout

- Every page inside the shell has one `<h1>` (the page title). The Assistant uses its conversation title, shown as the last breadcrumb in the top bar (`AssistantCrumb`). Its history is a `Sheet` pane like the task and job details (`ConversationsSheet`, opened by the history button of `AssistantHeaderActions` through `?history=true`, listing text-input chats newest first by day), not a permanent side panel, so the chat keeps the full width. Do not add a second `<main>`: `SidebarInset` already renders it.
- A list page is a `Card` (`tableCard`: the sidebar's fill, edge and shadow) with a header (icon, title, count `Badge`, `SearchInput`) and a body, and a `LayerFooter` (`components/surface.tsx`) tucked under the card, so the card's shadow falls on it.
- A list page's create action is a filled button in the card header next to the search (Tasks: New task, Jobs: New task, Providers: Add provider); the page header holds only Refresh. Per-row actions stay `outline` or `ghost`.
- The footer is always the same: a count on the left, how the data stays fresh on the right (see Lists).
- The Assistant is the one full-height page. It has no page header or footer and owns its scrolling.
- Details open in a `Sheet` (task, job) and creation in a `Dialog`. State that decides what is open lives in the URL (`/tasks/$taskId`, `/tasks/$taskId/sessions/$sessionId`, `/jobs/$jobName`, `?new=`), through `useNav`.
- Pane headers use `PaneHeader`, `PaneTabsList` and `PaneTab` so task and job panes match.

## Lists and tables

- A list of records is a Data Table: TanStack Table v9 with the shared `features` from `components/data-table.tsx`, rendered with the shadcn `Table`.
- Make Task/Job/Name-style columns sortable with `SortHeader`, and set `aria-sort` through `ariaSort`.
- Search is a `SearchInput` bound to the table's global filter. It must keep the `data-search` attribute so `/` focuses it.
- Page with `TablePagination` (10 rows). A summary on the Overview passes `limit` and links to the full list instead of paging.
- Children (sub-tasks) are table sub-rows, collapsed by default and opened by a search.
- A row can be clicked as a mouse shortcut, but it must contain one real button or link for the keyboard. Buttons inside the row call `stopPropagation`.
- Hide secondary columns below `md` and fold their content into the first cell's subtitle.
- The first cell of a record shows an `Item` with a tinted icon tile, its name and one line of detail (resource name for jobs, formatted prompt summary for tasks).
- Footer left text: `N of M <things> shown`, or `N matching` while a search is active. Right text: `Live updates` only if the list is fed by the event stream, otherwise `Refreshes every 15 seconds`. Never claim live updates the query does not have.
- Every list has the same four states, built from `states.tsx`: `Loading`, `ErrorBox` with retry, `Empty` for no data (with the create action if there is one) and `Empty` for no search match.

## Agent output (chat and sessions)

Anything an agent does is shown with the AI Elements patterns, built on `Trace`. Use the helpers in `agent-trace.tsx`; do not hand-roll a new disclosure.

- Thinking: `ReasoningTrace`. Tool call: `ToolTrace`. A tool named `<job>__<agent>` is a delegation: `SubagentTrace`.
- Arguments and results are shown in a `CodeBlock` (`JsonCode`), never as raw colored JSON. Plain text results are shown as text or Markdown.
- Running steps use the `running` status (shimmer), not a custom spinner. Failed ones use `error`. A tool or delegation whose result is an `{ error }` is a failed step with the error text in a destructive `CodeBlock`; a call still pending after its turn ended reads "did not finish" (`stepState` in `assistant-model.ts`); a thought is open while it runs. `lib/tool-result.ts` holds the readers of a result (`toolError`, `webSources`).
- A `search_web` call is a `SearchTrace`: one line with the query and the number of sources, opening to the sources as links (http and https only).
- Messages are `Message` with a `Bubble`; the thread is a `MessageScroller`.
- The prompt input is an `InputGroup` with a textarea, `Attachment` chips, a `+` attach button, the agent picker as a radio `DropdownMenu` and a round send button. Enter sends and Shift+Enter adds a line; show the hint with `Kbd`.
- The empty thread uses `Empty` and one-click starter prompts as outline `Button`s.
- The model for a message is chosen with `ModelPicker` (`features/models/model-picker.tsx`) beside the send button, preselected to the task's default model. A change in a session that already has messages asks for confirmation first, because the whole conversation is re-sent to the new model.
- A surface the agent shows with `render_ui` (A2UI 1.0) is rendered by `assistant-a2ui.tsx` through `LazyA2uiSurfaces`, so the renderer loads only for a chat that has one. It uses the library's Basic catalog cut down to the sixteen components `render_ui` allows (text, layout, Card, Button, inputs, Tabs, Modal, List, Icon and Table; no Image, Video or AudioPlayer, because they load URLs) and no functions (`surfaceCatalog`), with no Markdown renderer, themed by the `.a2ui-themed` class in `index.css`, which points the `--a2ui-*` variables at the palette tokens and gives Button (the Stage gradient for `primary`), and TextField the look of the app's own Button and Input, so every palette and both modes apply; tune a part there, check it in Reference → Components, and do not style its parts inline. The Table is the one component the catalog does not have: `a2ui-table.tsx` defines its schema (`TableApi`: `columns` of `{ key, title, sortable? }` and `rows` as a list of plain-cell objects or a binding) and draws it as a Data Table (TanStack Table with the shared `features`, `SortHeader`, `ariaSort` and the shadcn `Table`), so a sortable column sorts ascending, then descending, then back to the given order, and an empty cell sorts last; a further component of that kind is added the same way, to `render_ui` and the renderer together. Card, CheckBox, ChoicePicker, Slider, DateTimeInput, Tabs and Modal are not the library's Lit elements: `a2ui-shadcn.tsx` draws them with the app's Card (the Buttons, or Row of Buttons, that close its Column become its `CardFooter`), Checkbox, Radio Group, Toggle Group, Slider, Calendar in a Popover, Tabs and Dialog, as React implementations built from the catalog's own `*Api` (same schema, same bindings; the Card has its own node view because it looks at its child). Change one of them there, with shadcn parts and tokens, not in `index.css`; a Modal's trigger only opens the dialog and never sends its Button's action. A click goes to the agent as the next message through `api.resume` (`a2ui-action.ts`) and is shown as the action name with the agent's message beside it, and is ignored while a run is going. Icon names are Material Icons ligatures, drawn with the self-hosted `@fontsource/material-icons` font (no font service is called); `render_ui` accepts only the 59 names in `RENDER_UI_ICONS`. Inputs keep their value in the surface's data model, and a Button's action `context` returns it. The `render_ui` call itself is not shown as a tool step. Reference → Components (`/reference/components`, `features/reference/`) draws every one of the sixteen components, and a few together, with the same renderer and theme; add an example there when a component or one of its properties changes. A test keeps it to the catalog and every example valid.
- A delegation step whose sub-task is known shows that task's own steps and reply inside it (`SubagentTrace` with children, `SubagentWork` in `assistant-activity.tsx`), streamed from the sub-task's session, so one thread shows the whole run. `AssistantThread` pairs each step with a run once for the whole thread (`matchDelegations`: job, agent, request text, start order). At most 3 running sub-runs stream at once (`liveSubagents`); a step beyond that links to its task. A step with a run starts open, so the thread shows every sub-agent's work; a step the user closes unmounts its stream. A finished run's stream ends after its replay, so only running runs hold a connection.
- Keep a new agent step type in `agent-trace.tsx` so the chat and the task session render it the same way.

## Visual rules

- Colors come from tokens: `primary`, `muted`, `destructive`, `success`, `warning` and so on. Do not use raw Tailwind palette colors (`emerald-500`) for meaning. The JSON tree's syntax colors are the only exception.
- Color themes live in `packages/ui/src/theme/<id>.css`, one file per palette (`stage`, `violet`, `mono`), chosen with `data-palette` on `<html>` by the theme picker. Each file defines the same tokens in a light block and a `.dark` block; `packages/ui/src/theme/palettes.test.ts` fails when a token is missing. `stage` is the default: its file also owns the `:root` and `.dark` fallback and is imported first. To add a theme, copy a file, add its id to `packages/ui/src/theme/palettes.ts` and import it in `packages/ui/src/theme/styles.css`.
- Status colors (`destructive`, `success`, `warning`) and `--radius` are shared and stay in `packages/ui/src/theme/styles.css`. Add a new status color there with light and dark values, then map it in `@theme inline`. Add a new theme token to every palette file.
- The UI font is Plus Jakarta Sans, self-hosted through `@fontsource-variable/plus-jakarta-sans` and imported in `packages/ui/src/theme/styles.css`. Fonts are listed in `packages/ui/src/theme/fonts.ts`; the font picker in the header appears once the list has a second entry. To add one, run `bun add @fontsource-variable/<id>` in `packages/ui` and add a line to that list; it loads on demand and nothing calls a third-party font service. Text uses `font-sans`, which reads `--app-font` set by the provider.
- Keep muted text at 4.5:1 in every palette. `violet` (the original theme) has a few pairs just under that; fix them when you next touch it.
- Use the Tailwind type scale (`text-xs`, `text-sm`, `text-base`). No `text-[13px]`.
- Truncate single lines with `truncate` (with `min-w-0` on every flex parent), not `line-clamp-1`.
- Icons are lucide, sized by the component (`size-4`) unless there is a reason.
- The `Stage` wordmark uses `font-display` with `leading-tight` so descenders are not clipped.
- Support light and dark. Check every change in both.

## Interaction

- One primary action per view, filled (`Button` default). Secondary actions are `outline` or `ghost`. Maintenance actions (Register agents) are never the primary.
- Destructive actions use `ConfirmDelete`, sit apart from the primary action and name what will be deleted.
- Every async action shows a pending state (`Spinner` in the button, button disabled) and an outcome: a `toast` for a started action, an inline `role="alert"` message for a failure that stays in the form.
- A disabled action says why: a `title` on a wrapper for pointer users and a reason in the `aria-label` or nearby text. Do not rely on `title` alone.
- Forms: a `Label` for every field, `Required` or `Optional` in the label, a hint line under the field and a submit button that stays disabled until the form is valid, with the reason shown.

## Accessibility

- One `<h1>` per page, headings in order, landmarks not duplicated.
- Every icon-only button has an `aria-label`. Decorative icons and the status dot are `aria-hidden`.
- Controls are at least 28px high on desktop and 44px where touch is the main input: use `max-md:` classes to enlarge sidebar items, copy buttons and toggles.
- Do not convey state by color alone: pair it with text or an icon.
- Keyboard: every action reachable by Tab, visible focus ring (the shadcn default), `Escape` closes sheets and dialogs, `/` focuses search.
- Muted text must keep 4.5:1 contrast against its background in both themes.

## Responsive

- Design for 390px first, then widen. No horizontal page scroll: wide content (tables, code) scrolls inside its own container.
- Below `md`, the sidebar becomes a sheet, secondary table columns hide and row actions stack or shrink.
- Check each page at 390px and at desktop width before finishing.

## Checklist before you finish a UI change

1. `bun --filter @stage/ui build` (needed once on a fresh checkout before direct `bun test`), `bun run typecheck`, `bun test packages/ui apps/ui`, `bun run lint` and `bun run format:check` pass.
2. The page works in light and dark, and at 390px.
3. Loading, error, empty and no-match states exist and look right.
4. No new raw colors, arbitrary font sizes or duplicated components.
5. Keyboard path works and nothing is nested-interactive.
6. The browser console shows no errors or warnings.
