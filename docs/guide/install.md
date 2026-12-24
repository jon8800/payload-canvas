# Install

To start a new site, run `npx create-payload-canvas my-website`. This page is about adding the builder to a Payload app you have.

## Requirements

- `payload`, `@payloadcms/ui`, `@payloadcms/richtext-lexical` 3.90 or later (Payload 3 only, not the Payload 4 beta). Use 3.97 or later: 3.93 and 3.97 fix critical security problems. 3.97 needs Next.js 16.4.5 or later, and React 19.2.9 or 19.3.1 and later.
- `next` 16.3 or later, `react` and `react-dom` 19.2 or later
- `tailwindcss` 4.3 or later (the plugin compiles your Tailwind entry CSS)
- Node.js 20.9 or later
- Any Payload database adapter. Only Postgres is tested (see [Limits](./forms.md#limits)).

You do not need `transpilePackages` or a `sass` install. Optional: `@anthropic-ai/sdk` for the Anthropic adapter, and `payload-mcp-toolkit` with `zod` for the MCP tools.

## Run init

In the folder of your app:

```bash
npx payload-canvas init
```

It installs the packages, writes the files below, adds the plugin to your Payload config, and generates the import map and the types. It never replaces a file. What it cannot do itself, it prints at the end.

| Option | What it does |
|---|---|
| `--dry-run` | Shows what it would change, and changes nothing |
| `--collection posts` | Builds pages in your `posts` collection. Default `pages`, which it makes when your app does not have it |
| `--site "(marketing)"` | The route group of your site, when there are several |
| `--forms`, `--no-forms` | Sets up forms on pages, or not. Without it, `init` asks (and without a terminal it leaves them out) |
| `--no-install` | Writes the files only, and prints the commands |

Then start the app (`pnpm dev`), create a page with a title and a slug, and click **Builder**. Click **Publish** and open `/<slug>`.

Check a setup any time:

```bash
npx payload-canvas doctor
```

It finds mistakes that give no error of their own: shared classes or the theme missing on the site, a page route that shows drafts to visitors, a missing canvas route, an old import map, standalone output without the CSS files, and two copies of Payload or React.

If your app has one `app/layout.tsx` for everything, move your site into a route group first (`app/(frontend)`). The addresses stay the same. The canvas needs a root layout of its own.

### Forms on pages

With `--forms`, `init` also installs Payload's own form plugin (`@payloadcms/plugin-form-builder`, in your Payload version), or uses the one your app has. It writes:

- `src/components/builder/forms.tsx`: how forms look. Change it freely.
- `src/components/builder/components.ts`: the components of your own blocks, for the pages and the canvas. Add yours here.

Editors then build a form right on a page, or in the **Forms** collection, and find the answers in **Form Submissions**. File uploads, spam protection, emails and integrations are in [Form builder](./forms.md).

## What init writes

You can also make these files by hand.

### The Payload config

```ts
// src/payload.config.ts
import { defaultBlocks, websiteBuilder } from 'payload-canvas'

plugins: [
  // your other plugins first
  websiteBuilder({
    collections: { pages: { url: (doc) => `/${doc.slug}` } },
    blocks: defaultBlocks({ mediaCollection: 'media', linkCollections: ['pages'] }),
    css: { entry: 'src/app/(frontend)/globals.css' },
    staticPages: true,
  }),
]
```

- Keep `websiteBuilder` last in `plugins`. See [Troubleshooting](./troubleshooting.md#troubleshooting).
- The block list goes here only. The site and the canvas read it from the plugin. `defaultBlocks()` holds every built-in block; see [Built-in blocks](./custom-blocks.md#built-in-blocks).
- `staticPages` clears your static pages when content changes. See [Keep pages static](./rendering.md#keep-pages-static).
- All options: [Plugin options](./options.md#plugin-options).

Any collection works. The one `init` makes has drafts, a `title` and a `slug`, and lets visitors read published pages only.

After a change to blocks or collections, run `payload generate:importmap` and `payload generate:types`.

### The stylesheet

Your site's Tailwind entry (`@import "tailwindcss"`). The plugin compiles the classes of each page from it. The variables on `:root` are defaults: the **Theme** global in the admin overrides them. See [Theme](./styling.md#theme). Without a Tailwind entry, `init` makes `globals.css` and a `postcss.config.mjs`.

Tailwind resets the browser's default styles. If your site does not use Tailwind yet, check how your pages look after `init`.

### The canvas route

The editor shows the page in an iframe. The iframe loads a route of your app, so the canvas uses your real components and CSS.

- `src/app/(builder-canvas)/layout.tsx`: a root layout with your CSS and the theme, without your header and footer. Give `<body>` the same classes as your site's layout.
- `src/app/(builder-canvas)/builder-canvas/page.tsx`: renders `<BuilderCanvas server={builderCanvas} />`. Keep it a server component: only then does Next find the client components inside server-rendered blocks.
- `src/app/(builder-canvas)/builder-canvas/actions.ts`: a server action that renders blocks that load data. See [Server components in the canvas](./server-blocks.md#server-components-in-the-canvas).

**Blocks of your own** need their components on the canvas too. Functions cannot pass from a server page to a client component, so put them in a small client component:

```tsx
// src/app/(builder-canvas)/builder-canvas/CanvasClient.tsx
'use client'

import { BuilderCanvas, type BuilderCanvasProps } from 'payload-canvas/react/canvas'
import { components } from '@/components/blocks'

export function CanvasClient({ server }: { server: BuilderCanvasProps['server'] }) {
  return <BuilderCanvas components={components} server={server} />
}
```

Render `<CanvasClient server={builderCanvas} />` in the page. Give the same `components` to `BuilderPage` and `createCanvasServer`. Change the address with the `canvasPath` option.

How the canvas gets its CSS, in this order:

1. **Your site's CSS.** It holds every class Tailwind finds in your files, so your components look as on the site. Blocks do not have to list their classes.
2. **The theme** (`ThemeStyle`). Its `:root:root` rule wins over the `:root` defaults in your CSS.
3. **The classes in the layout.** The canvas compiles them in the browser from the same entry file. On the site, the generated CSS also comes after your CSS, so both show the same result.

The generated CSS matches only elements with the class `builder-css`, which `RenderLayout` adds to blocks. So it never changes the order of your own classes.

### The pages of the site

The site's layout loads the theme and the shared classes in its `<head>`:

```tsx
import { BuilderHead } from 'payload-canvas/react/server'

<head>
  <BuilderHead payload={getPayload({ config })} />
</head>
```

The page route loads a page and renders it:

```tsx
// src/app/(frontend)/[slug]/page.tsx
import { BuilderPage, loadPage } from 'payload-canvas/react/server'

export default async function Page({ params }: Props) {
  const { slug } = await params
  const { isEnabled: draft } = await draftMode()
  const payload = await getPayload({ config })
  const page = await loadPage(payload, { collection: 'pages', slug, draft })
  if (!page) notFound()
  return <BuilderPage payload={payload} collection="pages" doc={page} draft={draft} />
}
```

- `loadPage` gives visitors published pages only, and follows the collection's `read` access. With your own query, do both yourself: Payload's Local API skips access rules.
- `BuilderPage` renders the page's template or its own layout, resolves links with the `url` option of each collection, and serves the page's CSS as a cached file. It takes `components`, `resolveLink`, `linkComponent` (default `next/link`), `pageData`, `query`, `path`, `locale` and `priorityImages`.
- For a header or footer that is a builder document too, or your own page frame, use the parts it is made of: [Rendering on your site](./rendering.md#rendering-the-layout-on-your-site).

## Before you deploy

In development, Payload's Postgres adapter adds new tables and columns by itself. Before your first production deploy, create a migration and commit it:

```bash
pnpm payload migrate:create
```

Run it in production with `payload migrate`, or with `prodMigrations` in `postgresAdapter`. Never run `payload migrate` on a development database that uses push. See [Production](./production.md#production-and-docker).

Set `compress: false` in `next.config.ts` when a reverse proxy compresses responses. Next's own gzip adds a listener for each pause while it streams the large admin pages, and logs `MaxListenersExceededWarning` in production.

### Standalone output

Only with `output: 'standalone'`. On each save, the plugin compiles classes from your CSS entry and Tailwind's CSS files. It reads them from disk, so Next's file tracer cannot see them. List them in `next.config.ts`:

```ts
const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingIncludes: {
    '/*': [
      './src/app/\\(frontend\\)/globals.css',
      // Every local stylesheet the entry imports, e.g. `@import "./tones.css"`:
      './src/app/\\(frontend\\)/tones.css',
      './node_modules/tailwindcss/package.json',
      './node_modules/tailwindcss/*.css',
      // If the entry imports payload-canvas/forms/widths.css:
      './node_modules/payload-canvas/package.json',
      './node_modules/payload-canvas/dist/forms/*.css',
      // Every package your CSS entry imports, e.g. './node_modules/tw-animate-css/dist/*.css'
    ],
  },
}
```

Escape `(` and `)` in route group names: the paths are globs. `tracingIncludes(entry)` from `payload-canvas/css` returns these globs for the starter's packages, plus the local stylesheets the entry imports.
