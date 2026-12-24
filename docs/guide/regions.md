# Whole-page editing: regions outside the layout

Many pages show more than their layout. A header shows the page's `title` and `coverImage` fields; a post shows its author above the body. These fields are ordinary Payload fields, rendered by your own component before or after the layout. Without regions, the canvas shows the layout alone, so these parts are missing in the editor.

Regions make the canvas show the whole page and let editors edit those fields in place. The fields stay where they are: the builder never copies them into the layout, and no sync runs. A region is fixed: it can be selected and edited, but never dragged, duplicated or deleted.

Regions are optional. A site that builds its pages from blocks alone needs none of this, and the editor does no extra work without them.

**1. Name the regions** of a collection. Each region lists the document fields it shows, by dot path. Fields in rows, collapsibles and unnamed tabs are named directly; a path goes through groups and named tabs (`header.title`). Name an array or upload field as a whole.

```ts
websiteBuilder({
  collections: {
    pages: {
      field: 'layout',
      regions: [{ name: 'header', label: 'Header', fields: ['title', 'subtitle', 'coverImage', 'links'] }],
    },
  },
  // ...
})
```

The plugin checks the paths when it starts. It refuses the layout field and its own fields, Payload's `id`, `_status` and timestamps, `legacyFields`, join and virtual fields, paths through arrays, and a field in two regions.

**2. Put the page around the layout in one component**, used by the site and by the canvas. It gets the document, the layout to render, and `region`, which marks the part that shows a region:

```tsx
// src/components/PageFrame.tsx (a server component)
import type { ReactNode } from 'react'
import type { RegionMark } from 'payload-canvas/react'
import type { Page } from '@/payload-types'
import { PageHeader } from './PageHeader'

export function PageFrame({ page, layout, region }: { page: Page; layout: ReactNode; region: RegionMark }) {
  return (
    <>
      {region('header', <PageHeader title={page.title} subtitle={page.subtitle} image={page.coverImage} links={page.links} />)}
      <main>{layout}</main>
    </>
  )
}
```

`region(name, node)` adds no element. In the canvas it puts the region's mark on the first element of `node`. On the site you pass `siteRegion`, which returns `node` as it is. The frame's output holds client components (the layout outlet, the region mark), so the canvas page must be a server page that imports the action ([step 6 of Install](./install.md#the-canvas-route)).

**3. Render it on the site** with `siteRegion`:

```tsx
import { siteRegion } from 'payload-canvas/react'

<PageFrame page={page} region={siteRegion} layout={<RenderLayout layout={layout} css={css} components={serverComponents} />} />
```

**4. Render it in the canvas** with the `frame` option of `createCanvasServer`. The action file then holds JSX, so name it `actions.tsx`:

```tsx
// src/app/(builder-canvas)/builder-canvas/actions.tsx
'use server'

import config from '@payload-config'
import { createCanvasServer, type CanvasServerRequest } from 'payload-canvas/react/server'
import { blocks } from '@/builder'
import { serverComponents } from '@/components/blocks.server'
import { PageFrame } from '@/components/PageFrame'
import type { Page } from '@/payload-types'

const canvas = createCanvasServer({
  config,
  blocks,
  components: serverComponents,
  frame: ({ document, doc, layout, region }) =>
    document.collection === 'pages' ? <PageFrame page={doc as Page} layout={layout} region={region} /> : layout,
})

export async function builderCanvas(request: CanvasServerRequest) {
  return canvas(request)
}
```

`frame` gets the document's latest draft, read as the signed-in user, at `frameDepth` (default 1, so uploads and relationships arrive as documents), in the language the editor shows. It also gets `pageData`, `user`, `locale`, `context` and `mode`. Put `layout` where the page shows the layout: the canvas renders the live layout there, so every block stays selectable, draggable and editable at once. The layout sits in one `div`. To style that box (a flex row of blocks), render `<LayoutOutlet className="…" />` from `payload-canvas/react` instead of `layout`. Return `layout` alone (or `null`) to show the layout without a frame.

**What editors can do with a region:**

- Hover or click it on the canvas, or click it in the **Layers** panel above the tree. The inspector shows its fields; **Edit fields** opens the page settings drawer at the region's first field. The drawer is Payload's own form, so every field type works with Payload's validation, hooks and access.
- Double-click its text to edit it in place: text, textarea and rich text fields, also inside array rows and groups. Double-click an image (or drop a file on it) to replace it, as in blocks. The automatic mapping finds the elements by their values, as for blocks. For elements it cannot find, `frame` gets `mode` (`'canvas'`): pass it on and mark them with `editableText(mode, path)` and `editableImage(mode, path)`, with the field's document path (`links.0.label`). On the site, pass `'site'`.
- Each change saves to the document when editing ends, as the user: a draft on collections with drafts, so **Publish** publishes it with the layout. One Ctrl+Z undoes it, and redo works too.
- Saves from anywhere show on every open canvas: a region edit, the settings drawer, REST, another editor. The `saved` event lists the fields a save changed, and the canvas asks for the frame again.

**What protects the fields:**

- The fields endpoint (`POST {api}/builder/live/:collection/:id/fields`) takes only paths inside the regions. It checks the user's update access to the document and to each field (Payload's own document access) and says no with 403, instead of dropping the change without a word.
- Each change carries the value the editor saw, also through a long inline edit. When someone else changed the field since, the save is refused (409) and the canvas shows their value. The answer never holds values the user may not read, also inside groups and array rows, and a save keeps those fields as they are.
- Undo and redo of a region change write the language the change was made in, and expect the value the server stored after the fields' hooks.
- Someone else's document lock (the Edit view or the settings drawer) refuses the save with 423. While your own settings drawer is open, canvas edits of region fields wait: the drawer's form holds its own copy of the fields.
- An open settings drawer renews its protection. If a close or renewal request is lost, protection expires after the configured document-lock duration (300 seconds by default).
- Saves of one document never overlap. Payload's update reads the newest version and writes the whole version back, so two overlapping saves (a layout save and a settings autosave) could lose one of the changes. The plugin lets one update of a builder document run at a time, from Payload's read to the commit of its transaction. This applies to every builder collection, with or without regions. A save that cannot get its turn (a wait that would never end) fails with a clear 409 instead. Editors hear of a save only after the database committed it: a rollback or a failed commit announces nothing.

**When the frame cannot show,** the canvas says so above the layout, and the layout stays editable: no `server` on `BuilderCanvas`, no `frame` option, a frame that throws, or a frame that never renders `layout`.

Limits:

- The canvas edits text, textarea, rich text and upload fields of a region. Edit other field types (selects, checkboxes, relationships, dates) in the settings drawer.
- Typing in a region reaches other editors when the editing ends, not letter by letter.
- AI tools (MCP and the assistant) edit the layout only.
- Templates have no regions: a template's regions would be its sample document's fields. A template can show a frame without regions (`templates.frame`, below).

## The site's header and footer on the canvas

Many sites render every page between a header and a footer that are documents of their own, for example a "template parts" collection built in the builder. Without a frame, the canvas shows the page's layout alone, with no site bar and no footer. The `frame` option shows them around the layout. They are read only on the page: a click selects one, and **Edit** opens it in the builder.

**1. Turn on the frame** for the collections that render inside the header and footer. No regions are needed:

```ts
websiteBuilder({
  collections: {
    pages: { url: (doc) => `/${doc.slug}`, frame: true },
    posts: { templates: true, url: (doc) => `/posts/${doc.slug}` },
    'template-parts': {},
  },
  // Posts render through templates: show the frame around templates too.
  templates: { frame: true },
  // ...
})
```

**2. Render the parts in the `frame` option** of `createCanvasServer`, and mark each one with `part`. Load them as the site does, as the latest drafts:

```tsx
// src/app/(builder-canvas)/builder-canvas/actions.tsx
'use server'

import config from '@payload-config'
import { createCanvasServer, type CanvasServerRequest } from 'payload-canvas/react/server'
import { blocks } from '@/builder'
import { serverComponents } from '@/components/blocks.server'
import { loadSiteParts } from '@/lib/siteParts'
import { SitePart } from '@/components/SitePart'

const canvas = createCanvasServer({
  config,
  blocks,
  components: serverComponents,
  frame: async ({ payload, document, context, layout, part }) => {
    // A header or footer itself shows without a frame. `context` is a template's sample document.
    if (document.collection === 'template-parts') return layout
    const { header, footer } = await loadSiteParts(payload, context?.collection ?? document.collection, { draft: true })
    return (
      <>
        {header && part({ collection: 'template-parts', id: header.id, label: 'Header' }, <SitePart doc={header} />)}
        <main>{layout}</main>
        {footer && part({ collection: 'template-parts', id: footer.id, label: 'Footer' }, <SitePart doc={footer} />)}
      </>
    )
  },
})

export async function builderCanvas(request: CanvasServerRequest) {
  return canvas(request)
}
```

`SitePart` stands for the site's own code that renders a part's layout: `loadLayoutData`, `compilePageCss` and `<RenderLayout>` with the server map. Render it in `'site'` mode (the default), so its blocks get no editor marks.

`part({ collection, id, label? }, node)` adds no element. In the canvas it puts the part's marks on the first element of `node`. `collection` must be a builder collection; else the part shows, but cannot be opened, and the server log says so. `label` defaults to the collection's singular label. On the site, pass `sitePart`, which returns `node` as it is, so one frame component can serve both.

**What editors see:**

- Hover a part: a dashed outline with its name.
- Click it: the inspector says it is read only on this page, and the action bar shows **Edit Header**. Both open the part in the full-screen builder. **Back** returns to the page.
- Its blocks are not in the page's Layers and cannot be selected, dragged or edited on the page.
- A change to a part shows on the page when you open the page again, or when you come back to its tab (0.6.17).
- The page waits for its frame before it shows, so it does not jump when the header arrives (0.6.17; before, only pages with regions waited).

**The parts' CSS on the canvas** (0.6.17). The canvas compiles the classes of the parts' blocks (elements with `builder-css` outside the layout's box) with the page's own classes, into one sheet, and switches off the parts' own `<style data-builder-css>` tags. Two sheets would undo each other's breakpoints: a page's `hidden` after a header's `md:flex`. On the site, `compilePageCss` with every layout of the page does the same.

**Limits:** the canvas asks for the frame when it opens, again for another language, after a save of the page's own fields, and when its tab becomes visible again.
