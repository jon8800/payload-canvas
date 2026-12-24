# Rendering on your site

Most pages need two calls: `loadPage` and `<BuilderPage>` (see [the page route](./install.md#the-pages-of-the-site)). The rest of this page is about the parts they are made of. Use them for a page frame of your own, or for a header and footer that are builder documents too.

## Rendering the layout on your site

`RenderLayout` is a React Server Component. It walks the layout and renders each block with its component. It comes from `payload-canvas/react`. The helpers that call Payload (`loadLayoutData`, `loadTemplate`, `ThemeStyle`, `createCanvasServer`) come from `payload-canvas/react/server`, and the editor's canvas (`BuilderCanvas`) comes from `payload-canvas/react/canvas`. See [Entry points](./options.md#entry-points). The full page route is in [Install, step 7](./install.md#the-pages-of-the-site), the canvas route in [step 6](./install.md#the-canvas-route), and the theme in [Theme](./styling.md#theme).

| Prop | Type | What it does |
|---|---|---|
| `layout` | `Layout` | The layout, usually after `loadLayoutData`. |
| `blocks` | `BlockDefinition[]` | The same list as the plugin. |
| `css` | `string \| null` | The generated CSS from `<field>Css`. Rendered in a `<style>` tag. |
| `components` | `Record<type, Component>` | Your components, merged over the defaults. |
| `resolveLink` | `(link) => string \| null` | Turns links into an `href`. Default: the URL, or `/<slug>` for a loaded document. |
| `context` | `{ collection, doc }` | The document a template renders. See [Templates](./templates.md#templates-and-binding). |
| `pageData` | `Record<string, unknown>` | Data the page loads once for its blocks. See [Page data](./server-blocks.md#page-data-and--block-context--components). |
| `linkComponent` | client component | Renders the links of the button, link and menu blocks on the site. Default: a plain `<a>`. Pass `next/link` for client-side navigation and prefetching. It must be a client component (the menu is one and gets it as a prop). Your own components get it as `linkComponent` when you mark them with `withLinkComponent(Component)`. The canvas keeps plain links. |
| `priorityImages` | `number` | How many images of the first section load first (`fetchpriority="high"`, not lazy), in page order. Default `1`, usually the hero image. An image whose **Load first** is switched off keeps lazy loading. Videos do not count: their **Load first** is only what the editor sets. Give layouts further down the page (a footer) `0`. |

```tsx
import Link from 'next/link'

<RenderLayout layout={layout} blocks={blocks} components={components} linkComponent={Link} />
```

The interactive blocks (menu, carousel, popup, tabs, accordion, filter link) load their JavaScript only on pages that render them: their components load with `next/dynamic`. Do the same for a heavy client block of your own, in a `'use client'` module:

```tsx
'use client'
import dynamic from 'next/dynamic'
import { lazyBlock } from 'payload-canvas/react'

export const FormBlock = lazyBlock(dynamic(() => import('./Form').then((m) => m.FormBlock)))
```

`lazyBlock` gives the block its own Suspense boundary on the canvas, where it can mount after the page.

`loadLayoutData(layout, blocks, payload, options)` (`null` for `blocks`: the plugin's list; from `payload-canvas/react/server`) loads the documents that upload and relationship props point to, in one `find` per collection. Options: `draft`, `context`, `resolveLink`, `user`.

These documents load with the access of `user` (`overrideAccess: false`), like collection lists. Without `user` the read is anonymous: a document the visitor may not read stays an ID, and a field with read access for signed-in users only (a user's email) is left out. So a page never puts private fields in its HTML. In draft mode and in previews, pass the signed-in user (`(await payload.auth({ headers })).user`), or related drafts and documents only signed-in users may read stay IDs. Live saved sections are the exception: their collection is read with full access, because a section's blocks are part of the page.

Write a `resolveLink` when your collections have different routes. Pass the same function to `RenderLayout` and to `BuilderCanvas`:

```ts
import type { ResolveLink } from 'payload-canvas/react'

export const resolveLink: ResolveLink = (link) => {
  if (link.type !== 'reference') return link.url?.trim() || null
  // The loaded document after loadLayoutData, or still an ID.
  const doc = link.reference?.value as { slug?: string } | null | undefined
  if (!doc?.slug) return null
  return link.reference?.relationTo === 'posts' ? `/blog/${doc.slug}` : `/${doc.slug}`
}
```

### Custom components

Every block component gets the same props:

```ts
type BlockComponentProps = {
  block: Block                      // the stored block
  props: Record<string, unknown>    // props after data loading and link resolution
  className?: string
  slots: Record<string, ReactNode>  // rendered children per slot
  attributes: Record<string, string>                 // spread on the root element
  partAttributes: Record<string, Record<string, string>> // by slot or part name: spread on its element
  mode: 'site' | 'canvas'
}
```

- Spread `attributes` on the root element. In the canvas it holds `data-block-id`, which the editor needs to select and measure the block.
- Put `className` on the element that shows the block's look: the one with the background, the padding and the text. The Styles panel writes these classes, and a class on an outer wrapper cannot change a colour or a padding that an inner element sets for itself. When a component drops `className`, the Styles tab says so: "Changes here do not show on the canvas". For a block whose look must come only from your code, set `styles: false` on its definition: the inspector then shows no Styles tab and says that the site's code sets the design.
- Spread `partAttributes[slot]` on the element that holds a slot's children. For a part (a slot with `styles: true`, or a name in `parts`) it also carries the part's `className` (see [Classes on inner elements](./styling.md#classes-on-inner-elements)), so join it with any `className` you set on that element. Components written for 0.2 that read `slotAttributes` still work: it is the same object.
- Props are plain data. A component can be a client component (`'use client'`).
- Use one components map for the site and the canvas, in a file without server code:

```tsx
// src/components/blocks.ts
import type { BlockComponents } from 'payload-canvas/react'
import { PricingTable } from './PricingTable'

export const components: BlockComponents = { pricingTable: PricingTable }
```

```tsx
<RenderLayout layout={layout} blocks={blocks} components={components} resolveLink={resolveLink} css={css} />
<BuilderCanvas blocks={blocks} components={components} resolveLink={resolveLink} />
```

`BuilderCanvas` takes the same `blocks`, `components` and `resolveLink` as `RenderLayout`. It also takes `plugins` (your Tailwind plugins map, see [Styling](./styling.md#styling)) and `server` (a server action made with `createCanvasServer`, see [Server components in the canvas](./server-blocks.md#server-components-in-the-canvas)).

### Cache Components

With Next's Cache Components (`cacheComponents: true` in `next.config`), a route fails to build when a component reads data outside `<Suspense>` and outside `'use cache'`. The plugin's server parts work with it:

- **`ThemeStyle`** reads the Theme global inside its own `<Suspense>` boundary (fallback: nothing). It works as it is, in the `<head>` too, and the theme streams in with the dynamic part of the page. Pass `payload={getPayload({ config })}` (the promise), not an instance you awaited in the layout: a layout that awaits `getPayload` connects to the database outside any boundary, and the route fails. To put it in the static shell, render it inside your own cached component. The plugin clears the theme's cache tag (`theme.cacheTag`, default the slug `theme-settings`) after each theme save:

  ```tsx
  // src/components/SiteTheme.tsx
  import config from '@payload-config'
  import { cacheTag } from 'next/cache'
  import { getPayload } from 'payload'
  import { DEFAULT_THEME_SLUG } from 'payload-canvas'
  import { ThemeStyle } from 'payload-canvas/react/server'

  export async function SiteTheme() {
    'use cache'
    cacheTag(DEFAULT_THEME_SLUG)
    const payload = await getPayload({ config })
    return <ThemeStyle payload={payload} />
  }
  ```

  Put `<SiteTheme />` in the root layout's `<head>`. In the canvas layout, keep `<ThemeStyle payload={getPayload({ config })} live />` uncached, so the editor sees each save at once.
- **`loadLayoutData`, `loadTemplate` and `compilePageCss`** are functions that read Payload. Call them inside your own `'use cache'` function (with `cacheTag` and a revalidate hook on the collection) or in a component under `<Suspense>`. Draft mode and `searchParams` (collection list filters and pages) are request data: read them under `<Suspense>`, not in a cached function.
- **The canvas route** only renders `BuilderCanvas` (a client component). Its server action runs per request, so it needs nothing.
- **The admin.** Payload's admin layout reads the session on every request. Add `export const instant = false` to `src/app/(payload)/layout.tsx`, so the admin stays a request-time route.

## Page CSS as a file

Pass `cssHref` instead of `css` to `RenderLayout` on published pages. A `<style>` tag sends its CSS twice: once in the HTML and again in the React Server Components payload that Next.js puts in the same HTML. A file sends it once, and the browser keeps it across pages and visits.

```tsx
import { pageCssLink } from 'payload-canvas/react/server'

const cssProps = draft ? { css } : await pageCssLink(payload, css)
return <RenderLayout layout={layout} {...cssProps} />
```

`pageCssLink` stores the CSS in Payload's key-value store (`payload.kv`, the `payload-kv` table that Payload's migrations create) under a hash of the CSS, and returns `{ cssHref: '/api/builder/page-css/<hash>.css' }`. The plugin serves that file with a one-year cache. React puts the `<link>` in the `<head>` after the other stylesheets, and on a navigation waits for the file before it shows the page. The link switches itself off while Next.js keeps its page hidden after a navigation. When the store fails, `pageCssLink` logs a warning and returns `{ css }`, so the page keeps a `<style>` tag. A sheet that no page rendered and no browser asked for in 30 days is deleted. Keep `css` for drafts and live preview: their CSS changes with each edit.

## Keep pages static

Pages built with the plugin can be static: Next renders them once, and visitors get a cached file. Two things in an app undo that without an error:

- **A `not-found.tsx` that shows the site's header and footer.** Next puts its output into every page of the segment, also pages that exist. Each page then carries a second header and footer, and when the 404 page reads the request (`headers()`), every page renders on each visit. Keep it small and load the rest in the browser. The starter's `NotFoundPage.tsx` does this.
- **`headers()`, `cookies()` or `searchParams` in a page or its layout.** Read them only on the pages that need them.

Check the route list at the end of `next build`: public pages show `○` or `●`, not `ƒ`. Static pages also need their cache cleared when content changes. `websiteBuilder({ staticPages: true })` does it: a publish, an unpublish or a delete marks the pages stale, and each renders again on its next visit. Draft saves clear nothing. It covers the builder collections, templates, saved sections, forms, uploads, every collection these point to with a relationship, and your globals.

```ts
staticPages: {
  collections: ['reviews'],        // more collections that show on pages
  ignoreGlobals: ['admin-notes'],  // globals that do not
  tags: ['sitemap'],               // cache tags to clear too
}
```

A scheduled publish and a script run outside a Next request, so the plugin asks the running site to clear its pages. It needs `serverURL` in the Payload config (or `NEXT_PUBLIC_SERVER_URL`) for that. `context: { disableRevalidate: true }` skips the clear for one save.
