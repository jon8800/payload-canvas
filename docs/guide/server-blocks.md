# Server components in the canvas

Some block components load their own data: a model grid that calls `payload.find`, a review carousel, a blog listing, a FAQ from a collection. They are async server components, and they import Payload and your config. The canvas iframe is a client page, so it cannot import them. The canvas sends these blocks to a server action in the canvas route instead. The action renders them with your site's components and sends back the result as React Server Component output. Client components inside it (a carousel, a popup) work in the canvas as on the site. You do not change your components.

You keep two component maps:

- **The client-safe map** (`components`): for the canvas. It must not import server code.
- **The server map**: the client-safe map plus the server components. The site and the server action use it.

**1. Make the server map** in a file that only server code imports:

```ts
// src/components/blocks.server.ts
import { fromPayloadComponents } from 'payload-canvas/react'
import { blocks } from '@/builder'
import { ModelGridLeaf } from '@/blocks/leaves/modelGrid/component'
import { components } from './blocks'

export const serverComponents = {
  ...components,
  ...fromPayloadComponents({ modelGrid: ModelGridLeaf }, blocks),
}
```

**2. Give it to the server action** (see [step 6 of Install](./install.md#the-canvas-route)):

```ts
const canvas = createCanvasServer({ config, blocks, components: serverComponents, resolveLink })
```

**3. Render the site with it:** `<RenderLayout components={serverComponents} … />`.

The canvas renders a block on the server when:

- the block type has no component in the canvas's `components` (the default blocks always have one),
- its component is an `async` function, or
- its component is marked: `renderOnServer(Component)`, or `fromPayloadComponent(Component, { render: 'server' })`.

`createCanvasServer` options:

| Option | What it does |
|---|---|
| `config` | Your Payload config. Required. |
| `blocks` | The block definitions. Default: the plugin's `blocks`. |
| `components` | The server map. |
| `resolveLink` | The same link resolver as the site. |
| `pageData` | `({ payload, user, document, context, locale }) => data`: the page data. `locale` is the language the editor shows (null without localization); load your data in it. See below. |
| `frame` | `({ doc, layout, region, part, … }) => ReactNode`: the page around the layout, for collections with `regions` or `frame: true`. See [Whole-page editing](./regions.md#whole-page-editing-regions-outside-the-layout). |
| `frameDepth` | The `depth` of the document `frame` gets. Default 1. |

How it works in the editor:

- The first render shows a dashed box with the block's name. Then the server output shows. The box and the empty-slot boxes take their colour from the text colour around them (`currentColor`), so they read on a light and on a dark ground (0.6.17).
- The first render asks at once. After a change to the block (its props, its classes or its children), the canvas asks again 250 ms after the last change, and at the latest after 1 s. The changes of several blocks go in one request, because Next runs server actions one at a time. Requests that wait for each other go out as one call (`kind: 'batch'`, 0.6.27): when the canvas opens, the page data and the page frame come in one call, and the sample document and the page data load once for both. An action of your own that wraps `createCanvasServer` passes the request on as it is; an action that does not answer a batch gets each request alone. One request holds at most 100 blocks; more go in the next requests, one after another (0.6.17; before, the blocks after the 100th got "No answer from the server"). The old output stays on the screen until the new one is ready. It dims only when the answer takes longer than 300 ms.
- The canvas keeps the results by the block's content, so undo shows the earlier output at once. A block that did not change never asks again while the editor is open. Animation settings are not part of the content: the canvas puts them on the output itself, so the Motion tab never asks the server. When the editor saves a document (an image's alt text), the server blocks on screen ask again and keep their output meanwhile. Data that changes somewhere else (a new post) shows when you open the editor again.
- The data loads as on the site (`loadLayoutData`): the latest drafts, uploads and relationships one level deep, and the user's access for collection lists. In a template, bindings use the sample document.
- Only signed-in users of the admin collection get an answer.
- When a component fails, that block shows "Name: the preview failed" with the error. The other blocks are not affected.
- Selecting, dragging, the outline and the inspector work as for every block. The editor puts the block id on the first element of the output.
- Text and images edit on the canvas as in other blocks ([Inline editing](./editor.md#inline-editing)). When editing ends, the block renders on the server again with the new value.

## Slots in server-rendered blocks

The server renders each slot of the block as a small client component, a slot outlet. In the canvas, the outlet shows the children the canvas renders itself. So:

- Children that your component renders through the builder (`PayloadSlot`, or `slots` in a builder component) stay fully editable on the canvas: select, drag, drop, double-click to edit text. They update at once, without a request to the server. A child can be a server-rendered block too.
- Children that your component renders itself (`<RenderLeaves blocks={content} />`) render on the server with the block. They show correctly, but you cannot select them on the canvas. Edit them in the outline and the inspector. This is the same as for client components that render their own children.
- The server output can depend on the children's data, so a change to a child also asks for the parent again (after the same 250 ms). The parent keeps its output on the screen meanwhile, and children in outlets update at once.

Why not static HTML: the canvas would have to inject markup that React does not own. Client components inside it would not run, and the children in its slots could not stay live React elements.

## Page data and `{ block, context }` components

Some sites load data once per page and give it to every block, for example `<RenderBlocks blocks={blocks} context={{ services, reviewAggregate }} />`, with components written as `function Hero({ block, context })`. Use the adapter's `props` option for them:

```ts
export const components = fromPayloadComponents({ hero: HeroBlockRenderer, cta: CTABlockRenderer }, blocks, {
  props: (block, context) => ({ block, context }),
})
```

`block` holds `{ id, blockType, blockName, ...fields }`, with each slot as a nested array. `context` is the page data. The third argument is the `builder` prop.

Give the page data with one function, on the site and in the canvas:

```ts
// src/lib/pageData.ts (server)
export async function loadPageData(payload: Payload) {
  const services = await payload.find({ collection: 'services', depth: 1 })
  return { services: services.docs }
}
```

```tsx
// The site
<RenderLayout layout={layout} components={serverComponents} pageData={await loadPageData(payload)} … />
```

```ts
// The canvas server action
createCanvasServer({ config, blocks, components: serverComponents, pageData: ({ payload }) => loadPageData(payload) })
```

The loader also gets `user`, `document` (the document open in the builder, `{ collection, id }`) and `context` (a template's sample document). The canvas loads the page data once, before its first render, and server-rendered blocks get it on every render. The page data must be plain data.

Only components that ask for the page data get it: every `fromPayloadComponent` component, and components marked with `withPageData(Component)` (they get it as `pageData`). So a client component does not carry the page data in the page's payload.

A client component's props travel in the page's payload, `block` too. The stored block holds every block inside it, with their text and the documents a collection list loaded. A client component that reads from `block` only its own data and the ids, types and `hidden` flags of its inner blocks (to count or name them) can be marked with `withBlockShape(Component)`: on the site it gets `blockShape(block)`, an outline without the inner blocks' text, classes and documents. The built-in interactive blocks are marked. On the canvas every component gets the stored block.
