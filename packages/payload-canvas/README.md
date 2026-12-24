# Payload Canvas

<p align="center">
  <a href="https://github.com/jon8800/payload-canvas/blob/main/docs/media/drag-and-drop.mp4"><img src="https://raw.githubusercontent.com/jon8800/payload-canvas/main/docs/media/drag-and-drop.gif" width="960" alt="Dragging a section on the canvas while the other sections slide out of the way, reordering it in the Layers tree, and dropping a ready-made section onto the page"></a>
</p>

<table>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/jon8800/payload-canvas/main/docs/media/builder-dark.png" alt="The builder with a button selected and the Styles panel open"><br><sub>The full-screen builder: Layers, the live canvas, and the Styles panel.</sub></td>
    <td width="50%"><img src="https://raw.githubusercontent.com/jon8800/payload-canvas/main/docs/media/ai-assistant.png" alt="The AI assistant after the request 'Make the hero headline punchier'"><br><sub>The AI assistant edits the page from a prompt.</sub></td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/jon8800/payload-canvas/main/docs/media/multiplayer.png" alt="Another editor's cursor and selection on the canvas"><br><sub>Multiplayer: another editor's cursor and selection show live.</sub></td>
    <td><img src="https://raw.githubusercontent.com/jon8800/payload-canvas/main/docs/media/sections.png" alt="The Sections tab with section thumbnails"><br><sub>Ready-made sections with real thumbnails.</sub></td>
  </tr>
</table>

A visual page builder for Payload CMS 3. It adds a full-screen builder to the collections you choose. Editors drag blocks onto a live canvas, nest them without limit, and style them with Tailwind classes. AI agents can build and edit the same pages over MCP, and an open editor shows each AI change as it happens.

- Works in any Payload 3.90+ app on Next.js 16 and React 19.
- The layout is one JSON field per document. Nothing changes in your other fields.
- The site renders with React Server Components, as static pages, with your own components where you want them.
- Drafts, autosave, versions and access control stay Payload's own.
- Several people and AI agents can edit one page at the same time.

## Quick start

Add it to a Payload app you have:

```bash
npx payload-canvas init
```

Or start a new site with the starter: a demo, a calmer admin, forms, search and more.

```bash
npx create-payload-canvas my-website
```

`init` installs the package, adds the plugin to your Payload config, and writes the canvas route and a page route. Start the app, create a page with a title and a slug, click **Builder**, and publish. `npx payload-canvas doctor` checks the setup at any time. More: [Install](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/install.md).

## How it fits together

```ts
// src/payload.config.ts
websiteBuilder({
  collections: { pages: { url: (doc) => `/${doc.slug}` } },
  blocks: defaultBlocks({ mediaCollection: 'media', linkCollections: ['pages'] }),
  css: { entry: 'src/app/(frontend)/globals.css' },
  staticPages: true,
})
```

```tsx
// src/app/(frontend)/[slug]/page.tsx
const page = await loadPage(payload, { collection: 'pages', slug, draft })
if (!page) notFound()
return <BuilderPage payload={payload} collection="pages" doc={page} draft={draft} />
```

The block list goes in the plugin only: the editor, the site and AI agents all read it from there.

## Your own blocks

A block is a definition and a React component. The fields are Payload fields.

```ts
// src/blocks/pricing.ts
import { defineBlock } from 'payload-canvas/blocks'

export const pricing = defineBlock({
  type: 'pricing',
  label: 'Pricing card',
  category: 'Content',
  fields: [
    { name: 'plan', type: 'text', required: true },
    { name: 'price', type: 'number' },
  ],
  defaultClassName: 'rounded-xl border p-6',
})
```

```tsx
// src/components/blocks.tsx
import type { BlockComponentProps, BlockComponents } from 'payload-canvas/react'

function Pricing({ props, className, attributes }: BlockComponentProps) {
  return (
    <div className={className} {...attributes}>
      <h3>{String(props.plan)}</h3>
      <p>${Number(props.price)}</p>
    </div>
  )
}

export const components: BlockComponents = { pricing: Pricing }
```

Add the definition to `blocks` (`[...defaultBlocks(), pricing]`), and give `components` to `BuilderPage` and to the canvas. A block of yours with a built-in's type replaces it. More: [Custom blocks](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/custom-blocks.md).

## Guide

| | |
|---|---|
| [Install](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/install.md) | `init`, `doctor`, what each file does, before you deploy |
| [The editor](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/editor.md) | The builder view, content mode for clients, editing text and images in place |
| [Plugin options](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/options.md) | Every option and entry point |
| [Blocks](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/custom-blocks.md) | Your own blocks, and the built-in ones: tabs, carousel, accordion, popup, video and more |
| [Sections and components](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/sections.md) | Ready-made sections, variants, saved sections, components that stay in sync |
| [Styling](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/styling.md) | Classes, shared classes, the theme and design variables |
| [Animations](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/animations.md) | Entrance, hover, press, scroll and loop |
| [Templates and dynamic content](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/templates.md) | One layout for every post, bound fields, collection lists, conditions |
| [A/B tests](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/ab-testing.md) | Test another version of a section, read the result, use the winner |
| [Forms](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/forms.md) | The form builder, forms on pages, spam protection, submissions |
| [Rendering on your site](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/rendering.md) | Page parts, your own frame, static pages, Cache Components |
| [Server components in the canvas](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/server-blocks.md) | Blocks that load data |
| [Whole-page editing](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/regions.md) | Headers, titles and other fields outside the layout |
| [Existing Payload blocks](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/payload-blocks.md) | Use or move a `blocks` field you have |
| [Localization](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/localization.md) | One layout, text per language |
| [AI](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/ai.md) | The assistant, images, and agents over MCP |
| [Multiplayer editing](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/multiplayer.md) | Live cursors, comments |
| [References](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/references.md) | "Used in" for media and pages |
| [Production](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/production.md) | Docker, deploying, upgrading stored layouts |
| [Troubleshooting and limits](https://github.com/jon8800/payload-canvas/blob/main/docs/guide/troubleshooting.md) | Common problems, what it does not do |

Changes per version: [CHANGELOG](https://github.com/jon8800/payload-canvas/blob/main/CHANGELOG.md). Before 1.0, a minor version can change the API.

## License

MIT
