# Custom blocks

Declare a block with `defineBlock`. Props are Payload field configs. The editor builds its inputs from them, and the plugin builds a JSON Schema for validation and AI tools.

```ts
// src/builder.ts
import { defaultBlocks, defineBlock, linkField } from 'payload-canvas/blocks'

export const pricingTable = defineBlock({
  type: 'pricingTable',
  label: 'Pricing table',
  description: 'A price card with a button.', // the block library's tooltip, for editors
  icon: 'grid',               // a name from the editor's icon set; unknown names get a generic icon
  category: 'Marketing',      // group in the block library
  fields: [
    { name: 'plan', type: 'text', required: true },
    { name: 'price', type: 'number' },
    linkField({ collections: ['pages'] }),   // prop "link": URL or a page
  ],
  slots: { features: { allow: ['text', 'list'] } },  // named child lists; omit for a leaf block
  defaultClassName: 'flex flex-col gap-4 rounded-xl border p-6',
  // classes: only for a component in a package your CSS does not scan (see below)
  ai: {
    description: 'A pricing card with a plan name, a price and a call to action.',
    example: { props: { plan: 'Pro', price: 29 } },
  },
})

export const blocks = [...defaultBlocks({ linkCollections: ['pages'] }), pricingTable]
```

- `description` is one short plain sentence for editors. The block library shows it as the tooltip. Without it, the tooltip shows only the label. The library search also reads `ai.description`. Keep code and syntax out of it: those go in `ai.description`.
- `slots` declares where child blocks go. `allow` lists the accepted block types, or `['*']`. `max` caps the number of direct children: a full slot refuses insert, move, paste and duplicate (also from MCP and the assistant), and the canvas offers no drop target or "+" there. `min` is the fewest children: fewer block **Publish** but not draft saves. Three optional keys explain a slot to editors: `description` (one short sentence, shown inside the slot while it is empty, and given to MCP), `itemLabel` (Layers names each direct child without a name of its own "<itemLabel> 1", "<itemLabel> 2", …) and `newBlock` (`{ type, label?, className?, props? }`: the block the canvas "+" picker offers first in this slot). The carousel's `slides` slot sets all three: "Each block here is one slide", `Slide`, and a Stack named "Slide".
- `inline: true` says the block renders no link, button or other control of its own (an icon, a badge, a rating). Such a block may go directly inside a `link` block, whose content slot sets `allowInline: true`. A slot of your own can set `allowInline: true` too. `websiteBuilder` and `builderMcpTools` add the inline types to those slots' `allow` lists (`withInlineBlocks`); a slot's `disallow` still wins. Blocks without `inline` stay out of links. `validateLayout` applies the same rule itself, so a seed or a test can check a layout against your own block list. To check a collection list's picked `ids` as a relationship, give that list `defaultBlocks({ listCollections })`, as the plugin does with the collections that have a `url`. A list you do not build with `defaultBlocks` (for example from `fromPayloadBlocks`) can get the same preparation as `websiteBuilder` with `prepareBlocks(blocks, listCollections)` from `payload-canvas/blocks`. `listCollectionsOf(blocks, listCollections)` does only the collection list part.
- `parents` limits where a block may go: only directly inside the listed block types (never in the root list). The `listItem` block uses `parents: ['list']`. A new block whose slot accepts exactly one such type starts with children of it: the slot's `min`, or one. So a new list starts with one item, and new tabs start with two tabs.
- `upgrade(block)` turns a block stored in an older shape into the current one. The builder runs it when it opens a stored layout (the editor, the MCP tools), so the next save stores the new shape. Until then the component must still read the old shape. Return the same block when nothing changes. The form field blocks use it to turn the plugin's old `width` into classes ([Field width](./forms.md#field-width)). To give every stored layout the new shape at once, published pages and old versions too, run `pnpm payload canvas:upgrade` ([Stored layouts: upgrade and compile again](./production.md#stored-layouts-upgrade-and-compile-again)). Then the component can stop reading the old shape.
- `classes`: classes your component uses itself that your site's CSS does not have. Components in your app need no list: Tailwind finds their classes in your files, and the site's CSS has them on the site and on the canvas. List classes only for a component in a package that your CSS entry does not scan (no `@source` for it). The generated CSS styles only elements with the class `builder-css` (`BUILDER_CSS_CLASS` from `payload-canvas/blocks`), so add that class to each element that uses the listed classes. The built-in Menu block does this for its toggle, panel and links.
- Block fields keep Payload's `validate`, `hooks` and `access`. See [Validation, hooks and access on block fields](#validation-hooks-and-access-on-block-fields).
- `admin.condition` on a block field works in the inspector when it tests one sibling field, such as `(_, siblingData) => siblingData?.paint === 'client'` (0.6.17; before, the inspector always showed the field). The plugin turns it into a JSON rule (`admin.custom.builderCondition`), as for [existing Payload blocks](./payload-blocks.md#using-existing-payload-blocks). For any other condition, set the rule yourself: `admin: { condition, custom: { builderCondition: { field: 'paint', equals: 'client' } } }` (also `notEquals` and `truthy`). The server lists, at startup, each block field whose condition it cannot read.
- `parts` names inner elements that take classes of their own, for example a carousel's arrows. See [Classes on inner elements](./styling.md#classes-on-inner-elements).
- `defaultTab` (`'content'` or `'styles'`, 0.6.17) sets the inspector tab a block opens on when it is selected. Without it, a block with fields and no `defaultClassName` (on the block or any of its parts) opens on **Content**: its look comes from its props, not its classes. Other blocks open on the tab the user picked last (**Styles** at first). A tab the user picks by hand is kept for that block type in this browser and comes first. Every block with `slots` counts as a container in the Styles panel, so its **Layout** section starts open. When the **Style target** is a part, the canvas draws a dashed outline around that part's element (the renderer marks it with `data-builder-style-part` in the editor).
- `admin.custom.builderFormat` on a `text` field names a value check, for example `custom: { builderFormat: 'videoUrl' }` (the Video block's URL). The inspector shows the message while the user types, and a bad value blocks **Publish** but not draft saves. `videoUrl` is the only built-in format. Formats live in a registry in `payload-canvas/core` (`FORMATS`, `formatProblem`). The renderer can use the same parser (`parseVideoUrl`).
- `linkField()` stores `{ type, url, reference, newTab }`. The component receives it resolved, with `href`, `target` and `rel`.
- The 15 default blocks are `stack`, `grid`, `heading`, `text`, `richText`, `image`, `video`, `button`, `link`, `menu`, `list` with its `listItem` blocks, `divider`, `collectionList` (documents from a collection), `field` (a field of the document a template renders) and `repeat` (the rows of an array or hasMany field of that document).
- Field help in the inspector stays short. Put syntax and examples for agents in the field's `custom.ai.description`, and a hint inside an empty input in `admin.placeholder` (the inspector shows it).
- Props worth knowing on the default blocks:
  - `image`: `priority` (load first: `loading="eager"` and `fetchpriority="high"`, for the hero image; the first image of the first section gets it unless switched off, see `priorityImages`) and `sizes` (the HTML `sizes` attribute, for example `(min-width: 768px) 50vw, 100vw`). The media's focal point (`focalX`, `focalY`) sets `object-position`, so a cropped image keeps its subject. Payload's default 50/50 counts as unset, so an `object-position` class (`object-top`) sets the crop of a photo whose focal point nobody moved. Limit: a focal point set to exactly 50/50 loses to such a class. **Focal point** (`focal`, 0.6.19) sets the crop for this block only: a click on the picture in the inspector places it, the arrow keys nudge it (Shift: 10 at a time), and two inputs show it in percent. It wins over the media's focal point and over `object-position` classes, so one photo can have two crops on two pages. **Use the picture's own focal point** clears it. **Decorative** (`decorative`, 0.6.35) renders `alt=""`, even when the block or the media has alt text: screen readers skip the picture. Use it for a picture inside a link or a card whose text already names it, so the name is not read twice.
  - `video`: an upload or a link (YouTube, Vimeo or a video file), with `poster`, `autoplay`, `loop`, `muted` and `controls` (default on). New in 0.6.1, all off by default:
    - `decorative` (**Decorative**): for a background video. It sets `aria-hidden="true"` and `tabindex="-1"` and turns the controls off, also for YouTube and Vimeo.
    - `priority` (**Load first**): for the main video at the top. The poster preloads with `fetchpriority="high"` (React `preload()`, a `<link rel="preload" as="image">`). A video that the visitor starts gets `preload="auto"` (else `preload="metadata"`). An embed loads eagerly. Unlike an image, a video never gets it from `priorityImages`, because that would load the whole file: switch it on yourself.
    - Autoplay respects reduced motion. A `<video>` never gets the `autoplay` attribute. On the site a small client component starts it, and only when the visitor does not ask for less motion (`prefers-reduced-motion: reduce`). Otherwise the video shows its poster and stays paused. A change of that setting plays or pauses it. Its JavaScript loads only on pages with an autoplaying video. Without JavaScript the video stays on its poster. A YouTube or Vimeo embed cannot check the setting: the player decides.
    - An autoplaying video loads after the page (0.6.11). Its server HTML has the poster and no video file (`preload="none"`, no `src`). The script sets one file as the `src` when the page has loaded and the browser is idle, then plays it. So the poster paints first, and the video's bytes do not compete with the page's own files. Give an autoplaying video a `poster`: without one it does not wait (it would be an empty box). A paused video without controls loads no file: a visitor who asks for less motion downloads only the poster.
    - On the canvas and in section thumbnails an autoplaying video stays paused on its poster, and an embed does not autoplay, so editing stays calm.
    - The poster's focal point (`focalX`, `focalY`) sets `object-position` on the video, with the image block's rule: Payload's default 50/50 leaves the crop to the classes (`object-top`).
    - **Phone video** (`phoneVideo`, an upload, or `phoneUrl`, a video file link): a smaller copy that screens up to 767 px wide load instead (`<source media="(max-width: 767px)">`). Use an upright crop with the poster's framing: the poster's `object-position` applies to it too. To keep the framing, cut a crop of width `W` from a source of width `S` at `x = focalX% × (S − W)`. The file is picked once, when the video loads; a later resize does not switch it. An autoplaying video loads only the picked file: the script checks the screen width and sets that one `src`, so a phone never downloads the large file too (0.6.11; before, a browser could fetch both). A browser that cannot play the picked file keeps the poster and fetches nothing more (0.6.12): encode both files in the same format. A video that the visitor starts keeps both files as `<source>` elements, and the browser picks.
    - **Playback** (`playback`, 0.6.19): **In the page** (`inline`, the default), **Silent loop on hover** (`hover`) or **Opens in a dialog with sound** (`dialog`). See [Video playback modes](#video-playback-modes) below.
    - **Focal point** (`focal`, 0.6.19): the crop of this placement, as on the image block. The inspector shows the poster to click on.
    - A hero background video: in a stack with `relative isolate`, a `video` first with `autoplay`, `muted`, `loop`, `decorative`, `priority` and a `poster`, and the classes `absolute inset-0 -z-10 size-full object-cover`.
  - `button`: an optional icon before or after the label (0.6.18). Give the block list your icon names, and the components your icons: `defaultBlocks({ button: { icons: ICON_NAMES } })` and `builtinComponents({ icons })`, the same names and map as the [icon block](#built-in-blocks). The button then has **Icon** (empty: none) and **Icon side** (**After the label**, the default, or **Before the label**). The icon is decoration (`aria-hidden`), as tall as the text, and takes the classes of the button's `icon` part (**Style target** → **Icon**, for example `size-5`). Put a gap in the button's classes (`gap-2`). With an icon, the label sits in its own `<span>`, which the canvas edits in place. `builtinComponents({ icons })` includes the `button` component that draws the icon (`buttonComponent(icons)` from `payload-canvas/react`); a `button` key of yours wins over it.
  - `link`: the content slot also takes a `video`, for a card whose silent loop plays on hover. Only `playback: 'hover'` is valid there: a video with controls or a dialog button inside a link is invalid HTML, and `validateLayout` reports it (`nesting`, which blocks publishing, not drafts).
  - `heading`: `accent`, words of the text to highlight. They render as `<em>`. Style them with classes on the heading, for example `[&_em]:text-primary [&_em]:not-italic`.
  - `stack`: `as` (the inspector's **Tag**) also takes `ol`, `ul`, `li`, `dl`, `dt`, `dd`, `figure` and `figcaption`, for lists, term lists and captions. It takes no `p` or `span`: those cannot hold block children such as a heading.
- The `menu` block folds its links into a "Menu" button and a panel on small screens. Set `ctaLabel` and `cta` (a link) to add a button as the last row of that panel, for example the header's call to action, which a header hides on phones. The inline links, and so the wide-screen header, do not change. `toggleLabel` is the text of the menu button (default "Menu"). The menu's labels (`label`, `toggleLabel`, `submenuLabel`) store nothing until someone types one: empty, they use the site's labels (`builtinComponents({ labels: { menu } })`, see [Labels](#labels)) or English. The panel and dropdown colours read the theme's CSS variables (`--color-background`, `--color-foreground`, `--color-border`, `--color-primary`) with the system colours as the fallback, so the menu needs no particular design system.
- A `menu` item can have `children`: one level of links (`label`, `link`) in a dropdown. The item's own link is optional. With a link, the item shows the link and a small arrow toggle beside it, which screen readers hear as `submenuLabel` (default "{label} menu", localized). Without a link, the label is the toggle. The dropdown is a native `<details>`: Enter and Space open it, Escape closes it and returns the focus to the toggle, and it closes when the focus or a click leaves it. Opening one closes the others. A current child gets `aria-current="page"` and its parent `aria-current="true"`. In the small-screen panel the children show as a nested list. Its classes are in `MENU_CLASS_MAP` (`submenu`, `submenuToggle`, `submenuList`, `submenuLink`, `panelSubList`, `panelSubLink`); restyle them from the menu's `className`, for example `[&_li>details>ul]:rounded-lg`. Items without children render as before.
- The `field` block renders rich text with the `prose` typography (and `max-w-none`) when its own `className` has no `prose` class. Add `prose prose-lg` or another `prose` class to take control.
- `field` `path` takes a binding formatter after a `|` (see "Binding syntax"): `price|currency:EUR` gives `€1,200`, `publishedAt|date:en-GB` a date in that language, `content|readingTime` gives `5 min read`. The inspector edits it with the **Format** select under the field. `formatBindingValue(value, "currency:EUR")` in `payload-canvas/core` formats a value the same way.
- `field` and `richText` give each rich-text heading an `id` from its text, for `#id` links and the [table of contents](#table-of-contents): `headingId('Über uns & Preise')` is `uber-uns-preise`. A repeated text gets `-2`, `-3`, and a heading without letters or digits gets `section`. `richTextHeadings(value)` in `payload-canvas/core` lists the headings with the same ids (`{ id, text, level, node }`). Two rich texts on one page with the same heading text give two elements the same id; the first one wins a `#id` link.
- Photos in rich text (`field`, `richText` and `renderRichText`) render as one `<img class="builder-richtext-image">` with a `srcset` of Payload's resized copies that have the photo's own shape. Cropped sizes never join, so the whole photo shows at every screen width. The original joins only when it is light (not a PNG, 600 KB or less) and no copy is 1920 px wide. URLs get `?v=<id>-<updatedAt>`, so an edited photo gets a new URL. The image has `width` and `height` from the original, `loading="lazy"`, `decoding="async"` and `sizes="auto, (min-width: 1024px) 768px, 100vw"`. The alt text is the upload node's alt, then the media alt. An upload that is only an id (not loaded) renders nothing. Other files keep Payload's default link. Round the corners from the site's CSS: `.prose { --builder-richtext-image-radius: 0.75rem; }`. The default styles use `:where()`, so any rule of the site on `.builder-richtext-image` wins.
- A list holds its items as `listItem` blocks in its `items` slot, so each item can be selected, dragged, styled and edited on the canvas. Enter at the end of an item adds the next one; Backspace at the start of an item joins it to the one before. Older layouts stored the items as a prop (`props.items: [{ text }]`). `normalizeLayout` turns them into `listItem` blocks when a layout loads, and the List component still renders the old prop until the layout is saved again. A list whose `items` prop is bound to document data keeps the old form. A `listItem` takes an optional `link` (the same link group as `button`): the item renders as `<li><a href>text</a></li>`, and the text stays editable in place. Do not set it on items of a list inside a `link` block, because a link cannot hold another link; the item's link is a prop, so the link block's type rules do not catch it.

## Video playback modes

The video block plays in three ways. Set **Playback** in the inspector, or `props.playback`.

| Playback | What the visitor sees | What the visitor does |
| --- | --- | --- |
| `inline` | The video in the page, as before. | Plays it with the controls, or it autoplays. |
| `hover` | The poster. | Points at the video, or at the link or button around it, or tabs to that link: a silent loop plays. It pauses when the pointer or the focus leaves. |
| `dialog` | A button: the poster (or a silent loop) and a play label. Without a poster or loop: only the label, as a plain button. | Clicks it: the video opens with sound and controls in a modal dialog. |

- **Silent loop** (`previewVideo`, an upload, or `previewUrl`, a video file link): a short silent copy. In `hover` mode it plays instead of the video; without one the video itself plays, muted. In `dialog` mode it plays in the button on hover and focus, or all the time when **Autoplay** is on.
- **One at a time.** When a hover loop starts, the one that played before stops and drops its file, so a grid of cards keeps one video download open. A hover loop loads no file before the first hover (`preload="none"`), and a touch never starts one.
- **Reduced motion.** No loop plays for a visitor who asks for less motion: the poster stays. The dialog still opens.
- **The dialog** is a native `<dialog>` opened with `showModal()`: the page is inert behind it and does not scroll. Escape, the close button and a click on the backdrop close it. The player mounts only while it is open, so it stops and frees its file when it closes, and the focus goes back to the button. A YouTube or Vimeo link plays in the dialog too, with sound and controls. A phone copy (`phoneVideo`, `phoneUrl`) works as in the page.
- **Words.** **Play label** (`playLabel`, default "Play video") is the button's text. **Video name** (`title`) names the dialog and the button for screen readers ("Play video: Client story"). **Close button name** (`closeLabel`, default "Close video"). All three are localized.
- **Look.** The block's classes style the box (`aspect-video overflow-hidden rounded-xl`); the poster or loop covers it. Three parts take classes: `play` (the label), `dialog` (the dialog box; `backdrop:` classes colour the backdrop) and `close`. The plugin's own defaults (a dark pill at the lower left, a dark backdrop, the close button above the video) use `:where()`, so any class wins over them. They come in one `<style href="builder-video">` tag per page.
- **On the canvas** nothing plays and the button does not open the dialog: a click selects the block.
- The JavaScript of both modes loads only on pages that use them.

A film card that opens with sound, as one block:

```json
{
  "type": "video",
  "props": { "playback": "dialog", "video": 12, "poster": 13, "previewVideo": 14, "title": "Client story: Yakr", "playLabel": "Watch with sound", "focal": { "x": 30, "y": 40 } },
  "className": "aspect-video w-full overflow-hidden rounded-2xl",
  "partClassName": { "play": "bottom-6 left-6 bg-orange-500 text-black", "dialog": "max-w-6xl backdrop:bg-black/90" }
}
```

A card that links to a case study, with a loop on hover: a `link` block holding a `video` with `"playback": "hover"` and a heading.

## Change a default block: `extendBlock`

`extendBlock(list, type, patch)` returns the block list with one definition changed. Use it to add a field or a part to a default or built-in block without copying the block.

```ts
import { defaultBlocks, extendBlock } from 'payload-canvas/blocks'

export const blocks = extendBlock(defaultBlocks({ linkCollections: ['pages'] }), 'heading', {
  fields: [{ name: 'eyebrow', type: 'text', label: 'Eyebrow' }],
  parts: { eyebrow: { label: 'Eyebrow' } },
})
```

- As an object, `fields` go after the block's own fields, `parts` and `slots` join the block's own, `classes` are added, and every other key replaces the block's value.
- As a function, it gets the definition and returns the keys to change: `extendBlock(list, 'button', (def) => ({ fields: [...def.fields, arrow] }))`. Keys it leaves out stay.
- The definition keeps its `upgrade`, `parts` and `ai` text unless the patch sets them. A patch's `upgrade` runs after the block's own, so a site can move its old data to a new shape (see the `upgrade` key above).
- It throws when the list has no block of `type`, or when the patch changes the type. So a block that the plugin renames shows at once.
- The other definitions stay the same objects. The component stays the block's own: render the new fields with your own component under the same key in your components map.

## Where a block renders: `useCanvasMode()`

A block component can render differently in the editor. `useCanvasMode()` from `payload-canvas/react` tells a client component where it renders:

- `'site'`: the live website. This is the value on any page without the canvas.
- `'canvas'`: the editor's canvas iframe.
- `'thumbnail'`: the hidden canvas that takes the pictures of the section library.

Use it to keep heavy work out of the editor. This 3D block shows a still poster in a thumbnail, and pauses its animation loop on the canvas:

```tsx
'use client'
import { useEffect, useRef } from 'react'
import { useCanvasMode, type BlockComponentProps } from 'payload-canvas/react'
import { startScene } from '@/lib/scene' // your WebGL code: returns { pause(), resume(), dispose() }

export function ProductScene({ props, className, attributes }: BlockComponentProps) {
  const mode = useCanvasMode()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const poster = (props.poster as { url?: string } | undefined)?.url

  useEffect(() => {
    if (mode === 'thumbnail' || !canvasRef.current) return
    const scene = startScene(canvasRef.current)
    // On the canvas the scene draws one frame and stops, so the editor stays fast.
    if (mode === 'canvas') scene.pause()
    return () => scene.dispose()
  }, [mode])

  if (mode === 'thumbnail') return <img {...attributes} className={className} src={poster} alt="" />
  return <canvas {...attributes} ref={canvasRef} className={className} />
}
```

A server component cannot call hooks. When the canvas renders a block on the server (see [Server components in the canvas](./server-blocks.md#server-components-in-the-canvas)), the component gets the same value as its `canvasMode` prop: `'canvas'` or `'thumbnail'`. On the site the prop is missing. A component made with `fromPayloadComponent` gets it as `builder.canvasMode`, so a `{ block, context }` component can pass it on: `props: (block, context, builder) => ({ block, context: { ...context, mode: builder.canvasMode ?? 'site' } })`. Client components inside a server block call `useCanvasMode()` as usual.

## Inside an A/B test: `lazy`

A component inside a version of a running [A/B test](./ab-testing.md) gets `lazy: true`. The visitor may never see it, so load nothing ahead: no eager images, no preloads.

## Interactive blocks on the canvas

A tab, a slide or a popup keeps some content out of view. On the canvas, an editor must still reach that content, and must still use the block's buttons. `payload-canvas/react` has three tools for this:

- `useCanvasReveal(ref, onReveal)`: calls `onReveal(target)` when the editor selects a block inside the element of `ref` (on the canvas or in Layers), or that element itself. Show the hidden part there: open the item, scroll to the slide, pick the tab. Only the canvas sends the event, so on the site it never fires.
- `REVEAL_EVENT` (`'builder:reveal'`): the DOM event behind the hook. The canvas sends it from the selected block's element, and it bubbles. Listen for it yourself in code that is not a React component.
- `CANVAS_CONTROL_ATTRIBUTE` (`'data-builder-control'`): put it on the block's controls (arrows, dots, tab buttons, a close button). On the canvas a click on such an element works as on the site and selects nothing. The hover outline and the "+" do not show over it.

What the canvas does when a block is selected: it opens every closed `<details>` around the block, sends the reveal event from the block's element, and after two animation frames scrolls the block into view. When the selection is cleared (Escape), it sends the reveal event from `<html>`, outside every block, so a box that closes when the editor selects something outside it closes then too. So a native `<details>` needs no code. A block that moves its content with CSS transforms (a slider) can send `element.dispatchEvent(new Event('scroll'))` after each move, so the canvas measures the block outlines again.

A "Read more" block that hides part of its content:

```tsx
'use client'
import { useRef, useState } from 'react'
import { CANVAS_CONTROL_ATTRIBUTE, useCanvasReveal, type BlockComponentProps } from 'payload-canvas/react'

const CONTROL = { [CANVAS_CONTROL_ATTRIBUTE]: '' }

export function ReadMore({ attributes, className, partAttributes, slots }: BlockComponentProps) {
  const root = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  // The editor selected the block or a block in its hidden part: show it.
  useCanvasReveal(root, () => setOpen(true))
  return (
    <div {...attributes} ref={root} className={className}>
      <div {...partAttributes.more} hidden={!open}>{slots.more}</div>
      {/* On the canvas the button opens and closes the part, as on the site. */}
      <button {...CONTROL} type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Show less' : 'Read more'}
      </button>
    </div>
  )
}
```

The built-in carousel, popup and tabs use the hook and mark their controls. The disclosure and the accordion are native `<details>`, so the canvas opens them by itself.

A box that shows over the page on the canvas (an open popover, such as the built-in popup) is a layer. The canvas measures each one (`CanvasMeasurement.layers`) and marks the blocks inside it. Over a layer, the hover outline, selection, the "+" and drops reach only the layer's blocks, never the page under it. A click on the layer's padding selects its block. A click on its backdrop works as on the site and selects nothing. `reachableAt(measurement, point)` in `payload-canvas/core` gives the blocks and slots a point can reach.

## Validation, hooks and access on block fields

Block props live inside one JSON field, so Payload itself never runs the field logic of block fields. The plugin runs it, with the arguments Payload passes. It works the same for `defineBlock` fields and for blocks made with `fromPayloadBlocks()`, at any depth (groups, named tabs, rows, collapsibles, arrays and `blocks` fields inside props).

```ts
defineBlock({
  type: 'product',
  label: 'Product',
  fields: [
    { name: 'sku', type: 'text', validate: (value) => !value || /^[A-Z]{3}-\d{3}$/.test(value) || 'Use a SKU like ABC-123' },
    { name: 'slug', type: 'text', hooks: { beforeChange: [({ value }) => slugify(value)] } },
    { name: 'note', type: 'text', access: { read: ({ req }) => Boolean(req.user?.isAdmin) } },
    { name: 'price', type: 'number', access: { update: ({ req }) => Boolean(req.user?.isAdmin) } },
  ],
})
```

What runs where:

| Field logic | Runs | Effect |
|---|---|---|
| `validate` | On **Publish** (the builder's button, REST, Local API): every block, after the hooks. In the inspector: the server checks the selected block about half a second after each change (`POST …/validate`). The MCP `validateLayout` tool lists the messages as warnings. | A message blocks **Publish** only, never a draft, autosave or a live session save. It shows under the field and in the problem list. |
| `hooks.beforeValidate`, `hooks.beforeChange` | On every save on the server: the live session's draft save (about 1 s after the last change, never per keystroke), Publish, Unpublish, Revert, Restore, REST, Local API, GraphQL. | The returned value is stored. Every open editor gets it at once (see below). |
| `hooks.afterChange` | After every save. | As in Payload: the returned value changes only the saved document that the API returns, not the stored data. |
| `hooks.afterRead` | On every read: REST, GraphQL, the Local API, versions, and when the builder loads the document into its live session. | The returned value is what the reader gets. |
| `access.read` | On every read, unless `overrideAccess`. In the builder: when it opens, and again after edits to blocks that have access rules. | The prop is left out of what the user gets. A REST save from that user that leaves it out keeps the stored value. The builder's inspector hides the prop from that user, and inline editing on the canvas refuses it. |
| `access.update` (`access.create` for a new document) | On every live edit (people, the operations endpoint, MCP agents, the AI assistant) and on other saves, unless `overrideAccess`. In the builder: as `access.read`. | A live edit that changes the prop is refused as a whole, with "You cannot change Price (Product). Nothing was applied." Other saves keep the stored value, as Payload does. A new block may hold the prop only empty, at its default value, or as a copy of a value already on the page (duplicate, paste). The builder's inspector shows the prop read-only, with a lock and a tooltip. Inline editing on the canvas refuses it with "You cannot change Price. You do not have permission to edit it." |

Arguments. `validate(value, options)` gets the field config spread in, plus `data` (the whole document), `siblingData` (the block's props, or the group or array row), `blockData` (the block in Payload's shape, `{ id, blockType, ...props }`), `req`, `id`, `operation`, `collectionSlug`, `path`, `previousValue`, `event` (`'submit'`, or `'onChange'` from the inspector), `overrideAccess` and `preferences`. Hooks get `value`, `data`, `siblingData`, `blockData`, `originalDoc`, `previousDoc` (afterChange), `previousValue`, `previousSiblingDoc`, `req`, `operation`, `field`, `path`, `schemaPath`, `context`, `collection`, `global` (null), `overrideAccess`, `siblingFields`, and in afterRead also `findMany`, `depth`, `currentDepth`, `draft` and `showHiddenFields`. `path` is the value's place in the document, for example `['layout', 'blocks', 0, 'props', 'items', 1, 'label']`. `schemaPath` is `['layout', '<block type>', 'items', 'label']`.

Access in the builder. When the builder opens, the server runs `access.read` and `access.update` of every block prop for the signed-in user and sends the answer with the document (`GET …/meta`, field `fieldAccess`). The functions get the same arguments as above, with the stored values of the default locale. The answer has one rule per block type (for new blocks) and one per block whose data changes the answer (for example `update: ({ siblingData }) => !siblingData.locked`). After someone adds, removes or changes a block that has access rules, the editor asks again about a second later (`GET …/access`). The server keeps each block's answer for 30 seconds per user, so it runs only the functions of blocks that changed. A function that throws counts as "no".

Skipped, as in Payload: `validate` of a field its condition hides. Also skipped: `validate` of a prop the block binds to document data.

Hook values and several editors. The live session saves its layout about a second after the last change. When a hook changes a value in that save, the session applies the stored value as one more change from "Field hooks", so every open editor shows it (for example "Red Shoe" becomes "red-shoe" in every inspector). When nobody changed anything during the save, that change counts as saved: no second save. A value someone changed again during the save keeps their newer value, and the next save runs the hook on it. Publish, REST and other saves while the builder is open work the same way.

Payload's own default validators are not called again for block fields: the builder's own check already covers types, required props, lengths, ranges, row counts and email addresses. The plugin reads `validate`, `hooks` and `access` once, when it starts, because Payload later adds its defaults to the same field objects.

Limits:

- `access.read` hides a prop in the builder's inspector, but it does not keep the value secret from editors. Everyone who edits the page shares one live session, and the session sends the whole layout to every editor's browser. The canvas renders what the site renders, so a component that shows the prop shows it on the canvas too. Keep real secrets out of blocks, or give the people who must not see them no update access to the document.
- In an array, a row that refuses a field locks that field in every row of the inspector. The server still checks each row.
- On a collection without drafts, nothing is "published", so `validate` messages never block a save. They show in the inspector.
- Saved sections (`builder-sections`) store blocks without running their field hooks.
- `migrateBlocksField` writes through the database adapter, so no hooks run. The values come from the old field, where Payload already ran the hooks.

## Built-in blocks

`defaultBlocks()` holds more than the basic blocks: `disclosure`, `accordion`, `popup`, `tabs` (with its `tab` blocks), `carousel`, `marquee`, `tableOfContents`, `filterLink`, `adjacentLinks` (previous / next), `icon` and `stickyRunway` (**Sticky scroll section** in the editor, see [Scroll progress and the sticky runway](./animations.md#scroll-progress-and-the-sticky-runway)). `embed` (custom HTML) needs your permission: `defaultBlocks({ embed: {} })`. The site has their components already.

```ts
defaultBlocks({
  mediaCollection: 'media',
  icons: ['arrowRight', 'check'], // your icon set, for the icon block and the button's icon
  embed: {},                      // turns on custom HTML, for everyone who may edit the page
  builtins: ['tabs', 'carousel'], // only these; `false` for none. Default: all of them
})
```

Give the components your icons, and labels in your language:

```tsx
// src/components/blocks.ts
import { builtinComponents, type BlockComponents } from 'payload-canvas/react'
import { icons } from './icons'

// Call it once, at module level.
export const components: BlockComponents = { ...builtinComponents({ icons, labels }), pricingTable: PricingTable }
```

- Before 0.8.0 these blocks came from `builtinBlocks()`. A list with both still works: each block counts once, with the options of `builtinBlocks()`.
- The MCP tools and the AI assistant read the same `blocks` list, so they see each built-in you include, with its description and example.
- Every built-in takes its look from `className`. The definitions have plain `defaultClassName`s without colours. Inner elements that have their own entry in the **Style target** select are parts (see [Classes on inner elements](./styling.md#classes-on-inner-elements)). The other inner elements have `data-*` attributes, so you style them from the block's `className` with variants such as `[&_[data-page-gap]]:opacity-50`.
- **Replace a built-in** with your own block of the same type: add yours to the list. It wins over the built-in, before or after it. In the components map, a key of yours wins too. Two blocks of your own with the same type are an error.
- `builtinComponents()` returns every built-in component. The interactive ones (carousel, popup, tabs, accordion, filter link) load their JavaScript only on pages that render them, so blocks you do not use cost nothing on the page. The marquee and previous / next are server components with no JavaScript.
- For a photo that opens large, use a popup with a small image in its trigger and the large image in its content. For a background, put an `image` or `video` block first in a stack with `relative isolate`, and give the media `absolute inset-0 -z-10 size-full object-cover`. Mark a background video **Decorative**, and switch on **Load first** when it is the first thing on the page.

### Labels

The carousel, popup, tabs, table of contents, previous / next and menu have labels: the text of their controls and their names for screen readers ("Next slide", "Close", "Tab {n}", "On this page", "Previous and next", "Menu"). A new block stores none of them. An empty label uses the site's label, else the English one, which the empty input shows as its placeholder. Set the site's labels once, for example in its language:

```ts
const labels = {
  carousel: { label: 'Karussell', previousLabel: 'Vorherige Folie', nextLabel: 'Nächste Folie', dotLabel: 'Folie {n}' },
  popup: { closeLabel: 'Schließen' },
  tabs: { tabLabel: 'Reiter {n}' },
  tableOfContents: { label: 'Auf dieser Seite' },
  adjacentLinks: { label: 'Vorheriger und nächster Beitrag' },
  menu: { label: 'Hauptmenü', toggleLabel: 'Menü', submenuLabel: 'Untermenü {label}' },
} satisfies BuiltinLabels
builtinComponents({ labels })
```

- One block can still have its own label: type it in the block's props (under **Labels** for control labels). Label props are localized.
- With `menu` labels, the map also holds a `menu` component (the default menu with those labels). A `menu` component of yours that comes after it in the map wins.
- The English defaults are exported: `CAROUSEL_LABELS`, `POPUP_LABELS`, `TABS_LABELS`, `TABLE_OF_CONTENTS_LABELS`, `ADJACENT_LINKS_LABELS` and `MENU_LABELS` from `payload-canvas/blocks`.

### Icon

`icon` draws one icon in the text colour: an SVG file from the media library (**Your own icon**), or an icon of your site's icon set. For the set, `defaultBlocks({ icons })` takes the names as plain strings, so `payload.config.ts` loads no React. `builtinComponents({ icons })` takes the components by the same names. Let TypeScript check that both lists match:

```ts
// src/icons/names.ts (no React here)
export const ICON_NAMES = ['arrowRight', 'check', 'close'] as const

// src/icons/index.ts
import type { IconMap } from 'payload-canvas/react'
export const icons = { arrowRight: ArrowRight, check: Check, close: Close } satisfies IconMap<(typeof ICON_NAMES)[number]>
```

- Props: `name` (one of the names), `image` (an SVG from the media library, which wins over `name`) and `label`. Without a label the icon is decoration (`aria-hidden="true"`). With a label it is an image (`role="img"`, `aria-label`).
- Each icon component gets `className`, the ARIA attributes and, on the canvas, the editor attributes. Spread its props on the `<svg>`.
- An unknown name renders nothing on the site and a note on the canvas.
- An own SVG should have one colour: the file is a mask over the text colour. Use the image block for an SVG with several colours. When your media files come from another address (a CDN), it must send CORS headers, or browsers show no icon.
- The upload collection must accept SVG files (`image/svg+xml`), when it limits `mimeTypes`. Payload refuses SVG files that hold scripts.

**A button with an icon.** Put a `text` block and an `icon` block in a `link` block. An icon is an inline block, so it may go straight into a link. Give the link the button's classes (`inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2`). The `button` block takes an icon too, with `defaultBlocks({ button: { icons } })`.


### Collapsible and accordion

`disclosure` (**Collapsible** in the editor) is one show/hide item: a native `<details>` with a `summary` slot (always visible) and a `content` slot. It opens with the mouse and the keyboard without script, and the closed content stays in the HTML for search engines. `accordion` is a list of disclosures in its `items` slot (also a `repeat` or `collectionList` of disclosures). Include both: `include: ['disclosure', 'accordion']`.

- `disclosure` props: `open` (open at first) and `animate` (the content grows and fades in, in 200 ms, in CSS only; off with reduced motion, and in browsers without `::details-content`).
- On the canvas it starts open or closed as on the site. A click on the title opens or closes it, a double-click edits the title text, and selecting a block inside opens it.
- The summary slot refuses links, buttons and other controls: a `<summary>` is the button.
- Style the summary row with `[&>summary]:` classes and the content with `[&>div]:` classes on the disclosure. `open:` and `group-open:` classes style the open state, for example `group-open:rotate-45` on an icon in the summary.
- `accordion` props: `multiple` (default on; off keeps one item open, with the browser's exclusive `<details name>`) and `faqSchema`, **Mark up as FAQ for search engines** (default off). Turn it on only for real questions and answers: search engines treat FAQ markup on other content as spam.
- FAQPage JSON-LD: `RenderLayout` outputs it on the site by itself. When an accordion in the layout has `faqSchema` on, the layout renders one `<script type="application/ld+json">` with the questions (summary text) and answers (content text), with `<` escaped. Bound props, `field` blocks, repeats and collection lists give the document's values. Nothing is output on the canvas, or when no accordion opts in.
- `<RenderLayout faqJsonLd={false} />` turns it off, for a site that writes its own. `faqItems(layout, blocks)` and `faqJsonLd(items)` from `payload-canvas/blocks` build the same data, for example to merge the FAQs of several layouts into one script:

```tsx
const items = [layout, templateLayout].flatMap((value) => faqItems(value, blocks))
const jsonLd = faqJsonLd(items)
// <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
// and <RenderLayout faqJsonLd={false} … /> for those layouts
```

### Popup

`popup` is a box over the page: a video, a large photo, a form. It opens from a button, a link, or by itself. Its `trigger` slot is what the visitor clicks (a text, an icon, a small image). Its `content` slot is the box. The content stays in the HTML for search engines.

- The box is a native modal `<dialog>`. It keeps the focus inside and makes the page inert. Escape, the close button and a click beside the box close it, and the page does not scroll while it is open.
- The trigger renders inside a `<button>`, so its slot refuses links, buttons, other controls, popups and tabs.
- Props: `label` (the box's name for screen readers; empty: the first heading in the content) and `anchor`. With `anchor: 'newsletter'`, every link to `#newsletter` on the page opens the popup, and so does a page address that ends in `#newsletter`. With an anchor the trigger may stay empty: the site then renders no button.
- **A popup that opens by itself** (0.8.0): **Open by itself** in the Content tab, after some time (`openWhen: 'delay'`, `openSeconds`), after scrolling down (`'scroll'`, `openPercent`), or when the visitor is about to leave (`'leave'`: the pointer goes out at the top of the window; on a phone, a quick scroll back up).
  - **Show it again** (`openRepeat`): after some days (`openDays`, 7), on the next visit, on every page view, or never. After a visitor sends a form in the popup, it does not open by itself again. The browser remembers this (local storage); the server stores nothing.
  - **Only on these pages** (`openPages`): one address per line, `*` stands for anything, `!` leaves a page out. For a popup on the whole site, put it in the footer or another part every page shows.
  - It never opens over another box or while the visitor types. The code for this loads only on pages with such a popup, and pages stay static.
- Parts: the `trigger` and `content` slots, `panel` (the dialog box; `backdrop:` classes colour the backdrop, for example `backdrop:bg-black/60`) and `close` (the close button, placed absolutely in the panel). A new popup starts with a centred panel that fades and grows in (150 ms, `starting:opacity-0 starting:scale-95`; not with reduced motion) and a round close button.
- **A photo that opens large.** Put a small image in the trigger and the large image in the content. Give the panel `max-w-5xl p-0` and the content `gap-0`.
- On the canvas the box shows as on the site: centred over the page, with its backdrop. It opens when you click the trigger, or when you select the popup or a block inside it (on the canvas or in **Layers**). It is not modal: you select and edit the blocks in it as anywhere else, and a click on the box's padding selects the popup. Escape, the close button, a click on the backdrop and selecting a block outside it close it.
- Control label, under **Labels** in the Content tab: `closeLabel` ("Close"). An empty label uses the site's label or the English one (see [Labels](#labels)).

### Tabs

`tabs` shows one row of tab names and one panel at a time. Its `tabs` slot takes only `tab` blocks, at least two. A new tabs block starts with two. Each `tab` has a `label` (the tab name), an `item` slot (blocks shown in the tab itself, in place of the name) and a `content` slot (its panel). Include `tabs`: it brings the `tab` block with it.

- The first tab is open at first. It follows the WAI-ARIA tabs pattern: the arrow keys move between tabs (and wrap), Home and End jump to the first and last tab, and only the open tab is in the Tab order. Hidden panels stay in the HTML with `hidden`.
- Props: `label` (the tab row's name for screen readers) and `vertical` (the tabs stand in a column; the up and down arrows move). For a column, lay out the block with `flex flex-row gap-8` and give the `list` part `flex flex-col`.
- Parts: `list` (the row of tabs), `tab` (each tab button), `panels` (the box around the panels; without classes it fills the rest of the row, with classes the classes size it; a new tabs block gives it `min-w-0 flex-auto`, 0.6.24) and `panel` (each panel). The open tab has `aria-selected="true"`, so `aria-selected:` classes style it: a new tabs block starts with `aria-selected:border-current aria-selected:opacity-100`. A `tab` block's own `className` styles its own panel.
- The panel that becomes visible fades in: a new tabs block's `panel` part starts with `transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none`. Change or remove those classes in the Styles panel.
- On the canvas a click on a tab opens it, and selecting a block opens the tab that holds it.
- Control labels: `tabLabel` ("Tab {n}"), the name of a tab without a label (`{n}` is the tab number), and `pauseLabel` ("Pause") and `playLabel` ("Play"), the autoplay button.
- **Blocks in a tab** (0.6.23). Put blocks in a tab's `item` slot (in Layers), for example a heading and a line of text: the tab shows them instead of its `label`. Keep the `label` set: it is the tab's name for screen readers, and Layers shows it. Such a tab is a `<div role="tab">` (0.6.24), because a `<button>` may hold only phrasing content, not headings or paragraphs. Its blocks are its description (`aria-describedby`, on a wrapper with `display: contents`, so they lay out in the tab). Enter and Space open it, as on a button. A tab with only a label stays a `<button>`. The slot refuses links and other controls. On the canvas a click on a block in a tab selects the block and opens the tab.
- **Autoplay** (`autoplay`, `seconds`, 0.6.23). The block opens the next tab every `seconds` (default 5) while it is on screen. It shows a pause button (part `pause`, after the panels) and a line on the open tab that fills over the time (part `progress`, inside each tab; a new tabs block gives the `tab` part `relative` and the line `absolute inset-x-0 bottom-0 h-0.5 bg-current`). A mouse that rests on a tab for 150 ms opens it (0.6.24), so a pointer that crosses other names on its way to the panel opens none of them. While autoplay runs, the lazy pictures of the next panel load ahead (0.6.24). The block and the pause button have `data-state="playing"` or `"paused"` (0.6.24). The progress line's inline `display: block` applies only when its part has no classes. Autoplay holds while a mouse is over the block or the keyboard focus is in it (the pause button does not count) and while the block is off screen, and goes on after. It stops when the visitor picks a tab (click, tap or arrow key) or presses pause; **Play** starts it again. With reduced motion it starts paused. The editor never autoplays.
- **Your own pause button** (0.6.24). By default the pause button is a plain `<button>` with the `pause` part's classes. To draw it yourself (an icon, your site's button component), pass a client component to `builtinComponents({ tabsPause })`. It gets `state` (`'playing'` or `'paused'`), `label` (the pause label while playing, the play label while paused) and `buttonProps` (`type`, `onClick`, `data-state`). Spread `buttonProps` on a `<button>` and use `label` as its text, or as its `aria-label` when it shows only an icon. The tabs put your component in a box with the `pause` part's classes. On the site the component must come from a `'use client'` module, because the server hands it to the tabs.

  ```tsx
  'use client'
  import type { TabsPauseProps } from 'payload-canvas/react'

  export function TabsPause({ label, buttonProps }: TabsPauseProps) {
    return <button {...buttonProps} className="pill">{label}</button>
  }
  ```

- **A list on small screens** (`stackBelow`, 0.6.23): `sm`, `md`, `lg` or `xl` (Tailwind's default widths, 40rem to 80rem). Below that width there are no tabs: each tab shows with its panel under it, every panel open, no tab roles and no autoplay. The block becomes one column (`display: flex; flex-direction: column`), so its `gap` spaces the tabs and panels. The tab row and the panel box step aside (`display: contents`) and each tab and panel gets an inline `order`. Style the list with `max-lg:` classes, for example `max-lg:opacity-100` on the `tab` part. The layout comes from a small stylesheet the block adds once per page, so it is right from the first paint; the roles follow when the page runs.

### Embed

`embed` holds custom HTML: a booking widget, a map, a newsletter form from another service. It is off until you turn it on, because its code runs on your site:

```ts
defaultBlocks({ embed: {} })
// Only admins may change the code and the mode:
defaultBlocks({ embed: { canEdit: ({ req }) => req.user?.role === 'admin' } })
```

- Props: `code` (HTML, edited in Payload's code editor), `mode` and `title`.
- `mode: 'inline'` (**In the page**, the default) puts the HTML in the page. Its `<script>` tags run once the page loads: the browser runs those of the server's HTML, and the block runs them again after a page change in the app (it copies each script, so external scripts keep their order). This JavaScript loads only on pages with an inline embed.
- `mode: 'isolated'` (**In its own frame**) shows the HTML in a sandboxed `<iframe srcdoc>`. Scripts, forms and links to new tabs work, but the code cannot reach your page or the visitor's session (no `allow-same-origin`). A frame does not grow with its content: give the block a height, for example `h-96` or `aspect-video`. `title` is the frame's name for screen readers (empty: "Embedded content", or the site's label `builtinComponents({ labels: { embed: { title } } })`).
- The editor never runs the code. The canvas shows it in a frame with scripts off, with the page's styles for inline code. Empty code, or code with nothing to see (only scripts), shows a "Custom code" box.
- Access: `embed.canEdit` is a Payload field access function on `code` and `mode` (as `access.create` and `access.update`). Default: everyone who may edit the document may change them. Users without it see the code read-only. MCP agents and the AI assistant act as their user, so the same rule applies to them. See [Validation, hooks and access on block fields](#validation-hooks-and-access-on-block-fields).
- `embed.maxLength`: the longest code, in characters. Default 50,000 (`EMBED_MAX_LENGTH`). Longer code blocks **Publish**.


### Carousel

`carousel` shows the blocks of its `slides` slot as slides. It runs on [Embla Carousel](https://www.embla-carousel.com/). Each direct child is one slide: Layers names them "Slide 1", "Slide 2", … (unless a slide has its own name), the empty slot says "Each block here is one slide", and the "+" picker offers a **Slide** (a Stack named "Slide") first. Set how many slides show at once with each slide's `className`: `basis-full md:basis-1/2` (or a width such as `w-[85%]`). A single `collectionList` or `repeat` child makes each of its items a slide: set the basis on the item. Any other single child is one slide.

- Visitors swipe or drag the slides, click the arrows or dots, or use the arrow keys when the carousel has the focus.
- Props: `mode` (`scroll`: the slides slide sideways; `fade`: one slide fades into the next), `align` (**Slide position**: `start` or `center`, where the current slide sits when the slides are narrower than the carousel), `arrows` (default on), `dots`, `loop`, `autoplay` (milliseconds, 0 is off) and `label` (the region's name, default "Carousel").
- Dots: one per stop, not one per slide. When two slides show at once, six slides have three dots.
- The optional `previous` and `next` slots hold the content of the arrow buttons, for example an `icon` block. Empty, they show a chevron.
- Accessibility: the carousel is a `<section>` region with `aria-roledescription="carousel"` and its label. Each slide is a group labelled "2 of 6". The viewport takes the keyboard focus. The track announces slide changes (`aria-live="polite"`) unless autoplay is running.
- Autoplay shows a Pause button (WCAG 2.2.2). It pauses while the pointer is over the carousel and while it has the focus, stops when the visitor swipes, and never runs when the visitor asks for less motion.
- Style the inner elements as parts (`partClassName`, the **Style target** select): `slides` for the track (the gap between slides), `arrow` for both arrows (`disabled:` at either end without `loop`), `dot` for each dot (the current dot has `aria-current="true"`; its visible mark is its `::after`), `controls` for the row of controls and `pause` for the pause button. A new carousel starts with round bordered arrows and small round dots, in the text colour.
- Control labels, under **Labels** in the Content tab: `previousLabel` ("Previous slide"), `nextLabel` ("Next slide"), `pauseLabel` ("Pause"), `playLabel` ("Play"), `dotLabel` ("Slide {n}"), `slideLabel` ("{n} of {count}") and the `aria-roledescription` names `carouselRole` ("carousel") and `slideRole` ("slide"). `{n}` is the slide number and `{count}` the number of slides. An empty label uses the site's label or the English one (see [Labels](#labels)).
- On the canvas the arrows and dots work, the slides do not drag (you drag blocks there), fade shows as sliding, and autoplay is off. Selecting a block in a slide moves the carousel to that slide.
- Carousels saved before the move to Embla render as they are.

### Marquee

`marquee` is a row of logos or words that scrolls sideways without end. It is CSS only: a server component with no JavaScript. Each direct child of its `children` slot is one item; give images a fixed height (`h-8 w-auto`).

- Props: `speed` (`slow`, `normal` or `fast`: 60, 35 or 20 seconds per round), `direction` (`left` or `right`) and `pauseOnHover` (default on; it also stops while a link in it has the focus).
- The items render twice, so the row loops without a gap. The copy is hidden from screen readers and the keyboard. Keep the row wider than the screen: repeat a short list of items.
- Space the items with margins in the `children` part (a new marquee has `*:mx-8`), not with a gap, so the loop does not jump.
- The default `className` fades the edges with a mask, so it works on any background.
- With reduced motion, and on the canvas, it stands still and the items wrap.

### Table of contents

`tableOfContents` links to the H2 headings of a rich text field of the current document, for example the body of a post template. Bind its `content` prop to that field: `bindings: { content: 'content' }` (in the inspector, the bind button next to "Rich text"). It renders a `<nav>` of bare `<a href="#id">` links; style them with `[&>a]:` classes on the block.

- Props: `content` (the rich text, usually bound), `minHeadings` (default 3; with fewer headings the block renders nothing) and `label` (the nav's name, default "On this page").
- The `richText` and `field` blocks give each heading on the page an id from its text (`headingId(text)` in `payload-canvas/core`): lower case, accents dropped, other characters as hyphens, letters of every script kept ("Über uns?" becomes `uber-uns`). So the links find the headings with no setting. Only top-level H2 headings with letters or digits are listed.
- Headings with the same text get their own ids: the second `pricing-2`, the third `pricing-3`, the same ids the rich text renders.
- On the canvas, with too few headings, it shows three sample links, so it can be selected and styled.

### Filter link

`filterLink` is a link to the current page with one URL query value set, toggled or cleared. It pairs with a collection list's `queryFilters`: a filter link with `param: 'category'` and `value: 'news'` goes to `?category=news`, and the list filters by it. Its `children` slot holds the label (a text, an icon); links and controls are refused there.

- Props: `param`, `value` and `multiple`. An empty `param` clears every query value (the "All" link). An empty `value` clears its param. `multiple` adds or removes the value in a comma list (`?tag=css,react`) instead of replacing it. The page's other query values stay.
- The current filter gets `aria-current="true"`. Style it with `aria-[current=true]:` classes.
- A new filter starts the lists at page 1: the link drops `page`, and the `pageParam` of every paginated list in the same layout (`loadLayoutData` and the canvas give each filter link these as the runtime `$pageParams` prop). On a page whose path holds the page number (`pagePath`, see [Picked documents, random order and pages](./templates.md#picked-documents-random-order-and-pages)), the link goes to the bare path: `/blog/page/3` links to `/blog?category=news` (the runtime `$basePath` prop). Limit: a list in another layout (a page region) is not known, so its own page param stays.
- It is a client component that reads the browser's URL. The server renders a relative href (`?category=news`, or `/blog?category=news` with `pagePath`), so the link works before the script runs and search engines can follow it. The active state and the kept query values appear after hydration, with no hydration mismatch.
- With `RenderLayout`'s `linkComponent` set (0.6.33), the link is `next/link` with `scroll={false}`: a click changes the list without a page load, and the page keeps its scroll position. Without it, and on the canvas, it is a plain `<a href>`. Used directly in client code with a `linkComponent` prop, it renders that component (without `scroll`).
- `aria-current` follows client-side navigation: the link listens to `popstate` (Back and Forward) and to the Navigation API's `currententrychange` (`history.pushState`, which next/link calls). A browser without the Navigation API updates the state on Back and Forward and on the next page load only.
- `filterHref(path, query, { param, value, multiple, pageParams })` is the same rule as a pure function, for a component of your own. In a client component (`'use client'`), import it from `payload-canvas/blocks/client`. That entry holds only the helper. `payload-canvas/blocks` has it too, but a client file that imports from there ships every block definition (labels, field options, AI notes) to each visitor: about 11 KB gzipped on one site. A server component can use either entry.
- Send `noindex, follow` for filtered URLs.

### Previous / next

`adjacentLinks` (**Previous / next**) links to the previous and the next document of the same collection, at the end of a template: blog posts, case studies. It is a `<nav>` with two slots, `previous` and `next`. Each slot holds one collection list that finds its document with a value of the page's own document:

- `previous`: `sort: '-publishedAt'`, `limit: 1`, `where: { publishedAt: { less_than: '$page.publishedAt' } }`.
- `next`: `sort: 'publishedAt'`, `limit: 1`, `where: { publishedAt: { greater_than: '$page.publishedAt' } }`.

`createdAt`, or any date or number field, works the same way. The list's `item` slot is the link: a `link` bound to `$url` around a text ("← Previous") and a heading bound to `title`. The starter's post template shows the full pattern (`apps/starter/src/data/sections/postTemplate.ts`).

- On the site a side without a document renders nothing. With no document on either side, the whole block renders nothing. The canvas always shows both sides.
- Parts: the `previous` and `next` slots. A new block puts the next link at the end (`ms-auto`).
- Control label: `label` (the `<nav>`'s name, default "Previous and next").
