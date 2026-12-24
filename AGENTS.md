# Payload Canvas

A website builder plugin for Payload CMS v3: composable layout blocks, a visual drag-drop page builder with a Tailwind styles panel, templates with data binding, and AI page building over MCP with live updates. Turborepo monorepo with `apps/starter` (the Payload + Next.js app), `packages/payload-canvas` (the plugin and the React renderer, npm name `payload-canvas`), and `packages/create-payload-canvas` (CLI scaffolder).

## Direction

- The code so far was written by weaker AI models. Much of it is clunky or half working. **Nothing here is sacred** — any part can be ripped out, replaced, or redesigned. Do not preserve a pattern only because it exists.
- Goal: a robust, flexible builder that works with **any collection shape and any fields**, likely shipped as a Payload plugin (with the starter as a reference app). Inspiration: Shopify theme customizer, Elementor, Webflow.
- Later: make it agentic — an AI must be able to read the data model and the available blocks and build pages (MCP and/or skills). The owner's MCP plugin lives at `C:\Projects\sandbox\payload-plugins\payload-mcp-toolkit`.
- `docs/architecture.md` is the design. Read it before changing any part of the plugin. `docs/guide/` is the user guide (one page per topic, `packages/payload-canvas/README.md` is its short front page).
- `STRATEGY.md` holds the earlier product strategy. It predates the plugin direction and will be revised.

## Tech stack

- **Payload CMS 3.97** with the Postgres adapter, blocks stored as JSON
- **Next.js 16.5** (App Router, RSC by default, client components only at leaves). Payload 3.x supports Next 16 only, not 17. Bundled Next docs: `apps/starter/node_modules/next/dist/docs/`.
  - Request interception lives in `src/proxy.ts` (Next 16 renamed `middleware.ts`).
  - `revalidateTag(tag, profile)` takes 2 arguments — use `{ expire: 0 }` as the profile.
- **React 19.3**, **Tailwind v4** (CSS-first, no `tailwind.config`), **shadcn/ui**, **Base UI** primitives
- **TypeScript 7** (native compiler). `baseUrl` is gone; `paths` entries start with `./`.
  - The shadcn CLI mis-resolves `@/` without `baseUrl`: after `pnpm dlx shadcn@latest add <name>`, change `from "cn"` to `from "@/lib/utils"` in the new files and run `pnpm remove cn`.
- **Oxlint** (`.oxlintrc.json`), not ESLint. Vendored shadcn files in `src/components/ui/` are not linted.
- **pnpm 10** workspaces, **Turborepo**, **Turbopack** (never fall back to webpack)
- **PostgreSQL** locally and in production. Deployment target: VPS / Docker (no Vercel-specific features).

## Project rules

- **Never run `payload migrate` against the local dev database.** Dev uses `push: true` — Drizzle auto-syncs schema on `pnpm dev`. Migration files are only for production deploys; generate via `pnpm payload migrate:create` when prepping a release.
- **Don't hand-write migrations to express things Payload's collection config can already declare.** For compound unique constraints, use `indexes: [{ fields: [...], unique: true }]` at the collection level paired with `disableUnique: true` on individual fields.
- **Data migrations go through the Payload Local API**, not raw SQL, so they work on any database adapter.
- **No Tailwind utilities inside admin code.** Admin components use plain CSS (no SCSS: Payload 4 drops it) under `@layer payload-default` with Payload CSS variables only. Tailwind Preflight would leak into the admin and break Payload's UI.
- **Server Components by default** — push client boundaries to leaf nodes only.
- **Use public Payload APIs** (`@payloadcms/ui` exports, documented hooks) over deep imports of Payload internals.
- **Write files as UTF-8 without a BOM.** Turbopack fails to parse `tsconfig.json` with a BOM. On Windows PowerShell 5.1, `Set-Content -Encoding utf8` adds a BOM — use the Write/Edit tools instead.
- **Payload 4 is coming** (canary today). Keep admin UI code in a thin layer — Payload CSS variables, Base UI primitives, plain CSS — so it can be adapted when v4 changes the admin UI.

## Repository layout

```
payload-toolkit/                 # the repo folder
  apps/
    starter/                 # Payload CMS + Next.js app, admin at /admin; reference app for the plugin
  packages/
    payload-canvas/          # payload-canvas — the Payload plugin and the React renderer
      src/core/              #   pure: types (the contract), operations + inverse, tree, drop targets, schema, validation
      src/blocks/            #   defaultBlocks() (client-safe entry `/blocks`), linkField()
      src/live/              #   live editing: event bus, SSE events + operations endpoints
      src/mcp/               #   builderMcpTools() for payload-mcp-toolkit
      src/css/               #   Tailwind compile: server (save hook) and browser (canvas)
      src/protocol/          #   postMessage protocol between editor and canvas iframe
      src/admin/             #   editor UI (Payload-native, plain CSS, no Tailwind); server/ holds the full-screen view (RSC)
      src/plugin/            #   websiteBuilder(): fields, save hook, builder view + tab, templates collection, endpoints
      src/abtests/           #   A/B tests: blocks, inline scripts, split, statistics, count endpoint, sync, MCP tools
      src/ai/                #   AI assistant loop, chat and image adapters
      src/theme/             #   the Theme global and its CSS output
      src/migrate/           #   migrating existing Payload `blocks` fields into layouts
      src/react/             #   `payload-canvas/react`: RenderLayout, block components, canvas runtime (inline editing); react/server: loadTemplate + ThemeStyle
    create-payload-canvas/   # CLI scaffolder
  docs/architecture.md       # Target design — read before building
  STRATEGY.md                # Earlier product strategy (to be revised)
  AGENTS.md                  # This file (CLAUDE.md is a stub that imports it)
```

In the repo the starter compiles the package source via `transpilePackages: ['payload-canvas']`; the published package ships `dist/` (see `packages/payload-canvas/README.md`). `packages/payload-canvas/src/core/types.ts` is the shared contract — change it deliberately.

Builder rules that are easy to break:

- No `:has()` on a page-level element (`html`, `body`, `.builder-editor__body`) in admin styles, and no `*` after a `:has()`: every DOM change then restyles the whole admin. Set a data attribute instead (`src/admin/editor/page.ts`, which also replaces Payload's own two rules of this kind while the builder is open).
- The editor loads through `src/admin/screen/LazyBuilderScreen.tsx`. Never import `BuilderScreen` or `Editor` from a module the import map loads: every admin page would download the editor.
- Layouts are stored in canonical form (no empty `slots`/`props`/`bindings` objects, `hidden` only when true). Always read `block.slots?.[name] ?? []`, and run `normalizeLayout` on load.
- A prop that is `null` (or `''`) was cleared and stays empty. Only a missing key gets the field's `defaultValue` at render time (`withFieldDefaults`). The inspector stores `null` for a cleared field with a default and removes the key otherwise.
- `Position.index` is the block's final index in the target list; for a move within the same list, count after the block leaves.
- Every edit goes through `applyOperation(s)`; undo applies the returned inverse operations.
- Block components add no Tailwind classes of their own — styling comes only from `block.className`, because the generated CSS covers only classes in the data.
- `websiteBuilder()` must come after every plugin that moves fields (into tabs or groups), so the layout field stays top-level. The starter's `statusBadges()` runs after it: it only adds a list cell to `_status`.
- Block components receive only plain data (links arrive pre-resolved), so custom blocks may be client components. Never pass functions as component props.
- Generated layout CSS is scoped to block elements (`.flex:where(.builder-css)`); `RenderLayout` adds `builder-css` to every block's `className`. App components need no `classes` list (the app's own CSS covers them). Only a component from a package the app's CSS does not scan lists its classes in `classes` and puts `builder-css` (`BUILDER_CSS_CLASS`) on those elements.
- The inline scripts of A/B tests (`src/abtests/scripts.ts`) are plain text with published hashes for a Content Security Policy. A change needs new hashes (the test prints them) and a line in the changelog. `visitor.ts` holds the same rules for navigation inside the app: change both.
- Exactly one copy of `@payloadcms/ui` / `next` may be installed. After any dependency change, check that `readlink -f packages/payload-canvas/node_modules/@payloadcms/ui apps/starter/node_modules/@payloadcms/ui` all point to one `.pnpm` folder. The root `@babel/core` + `babel-plugin-macros` devDependencies exist only for this.
- Browser code of public pages imports leaf modules, never a barrel (`core/motionPlan`, not `core`): the bundler keeps every export any page uses. `src/blocks/clientSafe.test.ts` guards the entries.
- If Turbopack reports "Module not found" for a file that exists (after renames), restart the dev server.

`apps/starter/AGENTS.md` and `apps/starter/CLAUDE.md` are written by `next dev` itself. Commit them; do not edit them.

Key places in `apps/starter/src/`:

- `builder.ts` — the blocks list (default blocks + the custom `form` block), shared by site and canvas
- `data/sections/` — ready-made sections (editor library + seed)
- `components/BuilderContent.tsx` — site rendering. The theme comes from the plugin: `websiteBuilder({ theme })` and `<ThemeStyle>` from `payload-canvas/react/server`
- `app/(builder-canvas)/` — the canvas iframe route
- `globals/` — SiteSettings
- `proxy.ts` — redirects and the `x-pathname` request header
- Static pages: `websiteBuilder({ staticPages })` clears them when published content changes (a new collection that pages show, and that no builder collection points to, goes in its list). Public pages must stay static (`○`/`●` in the `next build` route list): never read the request in `not-found.tsx` or a layout, because Next puts `not-found.tsx` into every page

The editor opens full screen at `/admin/builder/:collection/:id` (a root admin view without Payload's nav; `packages/payload-canvas/src/admin/server/BuilderView.tsx`). The document's Builder tab and the layout field link there. Publish, unpublish and revert are live endpoints (`packages/payload-canvas/src/live/document.ts`); the top bar is `packages/payload-canvas/src/admin/editor/topbar/`.

## Commands

In `packages/payload-canvas`: `pnpm test` (node --test), `pnpm typecheck`, `pnpm lint`.

Run from `apps/starter/`:

- `pnpm dev` — dev server (also syncs the DB schema via `push: true`)
- `pnpm build` — production build
- `pnpm typecheck` — type check
- `pnpm lint` — Oxlint (must report 0 problems)
- `pnpm generate:types` / `pnpm generate:importmap` — run after changing collections, blocks, or admin components
- `pnpm seed:demo` — seed demo content
- `pnpm previews:widgets` — re-take the dashboard widget previews ("Edit dashboard" → "Add") from the running dev server; setup in `scripts/capture-widget-previews.ts`

Local DB: Postgres on `localhost:5432`, database `payload_toolkit_dev` (see `apps/starter/.env`).

## Current status

- **Done (0.8.0):** several selected blocks (`admin/editor/selection.ts`, `SelectionPane.tsx`), page checks with fixes (`admin/editor/checks/`, `ai/suggest.ts`), A/B tests (`abtests/`, `react/abtests/`), form integrations (`forms/integrations/`, `plugin/formIntegrations.ts`), popups that open by themselves (`popupOpen.ts`), colour schemes (`theme/schemes.ts`), parent hover (`core/styles/group.ts`), the session lease (`live/lease.ts`), the transfer guide for AI agents (`mcp/transferGuide.ts`).
- **Done:** releases up to 0.6.4 published to npm (`payload-canvas`, `create-payload-canvas`; releases run from a `v*` tag, see docs/releasing.md); the plugin with 15 default blocks (each with a `description` for the library tooltip); the full-screen builder view (`editor.openInBuilder` opens saved documents there) with one top bar (title rename, status, save state, preview, page settings drawer, publish / unpublish / revert); the visual editor (outline, canvas with zoom and drag-drop, Payload-native inspector, Webflow-like Styles panel over Tailwind classes, sections library, copy/paste, undo); inline text editing on the canvas (plain and rich text); the Theme global in the plugin; generated CSS; templates, data binding (paths, fallbacks, formatters with a Format picker, template strings), visibility conditions and condition rows (`where`, visibility, template conditions with priority), Field, Collection list and Repeat blocks; opt-in built-in blocks (`builtinBlocks`/`builtinComponents`: icon, accordion, popup, tabs, carousel on Embla, marquee, table of contents, filter link, previous / next, live saved sections); the canvas reveal and control API for interactive blocks (`useCanvasReveal`, `REVEAL_EVENT`, `CANVAS_CONTROL_ATTRIBUTE`); parts (`BlockDefinition.parts`, `block.partClassName`); editable classes (`builder-classes` collection, edited as chips in the Styles panel's one Classes field, one cached stylesheet via `ClassesStyle`); section variants with in-place switching (`block.section`); drop outlines while dragging; the AI settings global for API keys; `useCanvasMode()`; per-block lazy client JS and `linkComponent`/`withClientLinks`; multiplayer over SSE (Payload's document lock stays on for non-layout fields); a "+" between blocks on the canvas with an insert picker; saved sections ("Save as section…", `builder-sections` collection, in the library, MCP and the assistant); real section thumbnails (hidden `?mode=thumbnail` canvas, cached in IndexedDB); MCP tools for `payload-mcp-toolkit` (OAuth sign-in on in the starter); the AI assistant panel (`src/ai/` provider-agnostic loop over Payload-style adapters: OpenRouter, Cloudflare Gateway / Workers AI, OpenAI-compatible, Anthropic, fake; `src/admin/editor/assistant/` UI); AI image generation as a separate image adapter (`ai.images`, `generateImage` tool for the assistant and MCP, Generate action on image fields); existing Payload `blocks` configs as builder blocks (`fromPayloadBlocks`, `fromPayloadComponent`, `migrateBlocksField`); forms on pages (`formBlocks()`: a Form block whose children are field blocks, synced to the forms collection on publish, "Use a saved form" and "Move into this page", form-wide and per-field part classes); server-rendered blocks on the canvas (`createCanvasServer`); Payload field validate/hooks/access on block props; localization (props mode, per-block `locales`); references and "Used in"; the editor's left panel as Layers / Blocks / Sections tabs, resizable panels and canvas, Base UI selects and sliders in `admin/editor/ui/`; animations (`block.motion`: entrance with stagger, hover, press, scroll, loop; the inspector's Motion tab with Preview and a "Play animations" canvas toggle; the runtime in `payload-canvas/src/react/motion/` on the `motion` package, loaded only on pages with motion); page regions for whole-page editing (`regions` collection option, the canvas page frame, region editing in the editor, the write gate for overlapping saves); the page frame without regions (`frame` collection option, `templates.frame`) with read-only parts that open another builder document (`part()` in the frame, for the site's header and footer); the form builder for `@payloadcms/plugin-form-builder` (`websiteBuilder({ forms })`: the form's `fields` blocks field in the page editor, settings in the right panel through a `panel` region, the app's form as the canvas preview through the page frame, display conditions in `payload-canvas/forms` with the `formSubmissionConditions` hook; MCP form tools and the assistant's form mode over `formFieldOps`; per-form spam protection with `formSpamProtection` (site defaults with `defaults`); the submissions admin with `formSubmissionsAdmin`; the built-in `checkboxes` field type; the running form for a site's own renderer in `payload-canvas/forms/react` (`CanvasForm`, `useFormField`, `useFormSubmit`, `formBlockView`), which the starter's renderer uses); array row labels by content (`rowLabel` in core, `ArrayRowLabel`); the starter app with a demo seed (9 editable classes via `seed:classes`, a Components page, dev auto-login with `DEV_AUTOLOGIN_EMAIL`), list cells by field type (`src/admin/list/`), and a reference index (`src/admin/references/`) that keeps the dashboard's Unused media and Broken links to one query each. Maintenance of stored layouts (`maintain/`, 0.6.22): `upgradeStoredLayouts` and `recompileStoredCss`, run as `pnpm payload canvas:upgrade` and `canvas:css` (the plugin adds them to `config.bin`); the theme's `darkSelector`. Tabs with blocks in a tab (`item` slot), autoplay and a list layout on small screens (`stackBelow`), and the Styles panel's **Pin** (`core/styles/pin.ts`) (0.6.23). Tabs: a site's own pause button (`builtinComponents({ tabsPause })`), `data-state`, the `panels` part, `<div role="tab">` for tabs with blocks, a hover delay and loading the next panel's pictures ahead (0.6.24).
- **AI testing without a key:** set `BUILDER_AI_FAKE=1` in `apps/starter/.env` (dev only) for a scripted fake model. Remove it afterwards.
- **Next:** mentions and email notifications for comments; the slot property for components; the larger ideas from the December 2026 review (the `max-*` and container Styles variants), each with a design note in `docs/design-notes-motion-theme-media.md`. Done from that list: `extendBlock`, button icons, data attributes, the object-position and backdrop-blur controls (0.6.18); video playback modes and a focal point per placement (0.6.19); scroll progress and the sticky runway (0.6.20). Multiplayer runs in one server process only (see docs/architecture.md section 12, "Limits").

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
