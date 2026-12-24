# Using existing Payload blocks

A site that already has a Payload `blocks` field (for example `pages.layout` with sections and nested blocks) keeps its field, its block configs, its components and its content. Point the builder at that field. The builder then edits the field itself: there is one source of truth, no second copy of the page, and nothing to migrate.

```ts
websiteBuilder({
  collections: { pages: { field: 'layout', url: (doc) => `/${doc.slug}` } },
  blocks,
  // Required here too: the canvas compiles your Tailwind against it. Pass every @plugin of the entry.
  css: { entry: 'src/app/(frontend)/globals.css', plugins: { '@tailwindcss/typography': typography } },
})
```

The type of the field decides how the builder stores the layout. A `blocks` field: the builder reads and writes that field. A `json` field, or no field with that name: the builder's own JSON layout, with every feature. There is no switch per document.

What carries over:

- **Block configs.** `fromPayloadBlocks()` turns Payload `Block` configs into builder blocks. Every field stays a Payload field config, so the inspector shows it with Payload's own inputs: text, textarea, email, code, number, checkbox, select, radio, date, upload, relationship, rich text, JSON, point, group, array, row, collapsible and tabs (also `hasMany` text and number).
- **Nested blocks fields become slots.** A `blocks` field at the block's own level (also inside rows, collapsibles and unnamed tabs) becomes a slot with the same name. Its `blocks` and `blockReferences` become the slot's `allow`, and its `maxRows` and `minRows` become the slot's `max` and `min`.
- **Conditions.** An `admin.condition` that tests one sibling field, such as `(_, siblingData) => siblingData?.type === 'custom'`, becomes a JSON condition. The inspector hides the field, and an empty required field that is hidden does not block publishing.
- **Components.** `fromPayloadComponents()` renders components written for Payload's data (`{ blockType, ...fields }`) unchanged.
- **Field logic.** `validate`, field hooks and field `access` of the block fields run in the builder and the API, as in Payload. See [Validation, hooks and access on block fields](./custom-blocks.md#validation-hooks-and-access-on-block-fields).
- **Content.** Nothing to convert: the builder edits the blocks field itself.
- **Canvas editing.** Text and images of your components edit in place on the canvas, with no marks in your code. See [Inline editing](./editor.md#inline-editing).

## Step by step

These steps assume a site like this: `pages.layout` is a `blocks` field that references section blocks (`fullWidth`, `twoColumn`) from `config.blocks`, and the sections have nested `blocks` fields (`content`, `leftColumn`, `rightColumn`) with leaf blocks.

**1. Install** the package and add the canvas route, as in [Install](./install.md).

**2. Point the builder at your blocks field** (`field: 'layout'`, as above). Keep the field as it is: its place, its admin options, its hooks, its access and its versions do not change. The plugin adds a Builder tab, and a hidden virtual field (`layoutBuilder`, no database column) that carries the editor's config.

**3. Make builder blocks from your block configs.** Put them in the client-safe blocks file:

```ts
// src/builder.ts
import { defaultBlocks, fromPayloadBlocks } from 'payload-canvas/blocks'
import { allLeafBlocks, allSectionBlocks } from './blocks'

const siteBlocks = fromPayloadBlocks([...allSectionBlocks, ...allLeafBlocks], {
  // The blocks the page's own blocks field allows. The others go only inside the sections that take them.
  root: ['fullWidth', 'twoColumn'],
  // Builder types become siteHeading, siteImage, …, so they do not clash with the default blocks.
  prefix: 'site',
})

export const blocks = [...defaultBlocks({ linkCollections: ['pages'] }), ...siteBlocks]
```

| Option | What it does |
|---|---|
| `references` | Your `config.blocks`, when the list you pass does not hold every block that `blockReferences` names. |
| `root` | Slugs that may go in the page's root list. Every other block gets `parents`: the blocks whose nested blocks fields take it, as in Payload. Default: every block may go anywhere. |
| `prefix` | Prefix for the builder `type` (`prefix: 'site'` turns `heading` into `siteHeading`). You need it when a slug is also a default block (`heading`, `image`, `button`, `richText`, `list`, `link`, …). The plugin refuses two blocks with the same type. Payload data keeps its `blockType`. |
| `styles` | Adds `className` and the Styles panel. Default `false`: your components style themselves. |
| `category` | Library group for blocks without `admin.group`. Default "Site sections" (blocks with slots) or "Site blocks". |
| `overrides` | Per slug: `label`, `category`, `icon`, `styles`, `defaultClassName`, `classes`, `ai`, `parents`, and `slots` (merged into a slot, for example `{ content: { allow: ['*'] } }`). |
| `onWarning` | Gets the messages about things that do not carry over. Default: `console.warn` outside production, each message once per server process and once per page load. `false` turns them off. |

`labels.singular` becomes the label, and `admin.group` the library category. `interfaceName`, `dbName`, `imageURL` and the block's own admin components are not used.

Every block type the field holds, at any depth and through `blockReferences`, needs a builder block. The app does not start without one, and the error names the missing slugs.

**4. Wrap your components.** Use the same map as your `RenderBlocks`, keyed by Payload slug:

```ts
// src/components/blocks.ts (client-safe)
import { fromPayloadComponents } from 'payload-canvas/react'
import { blocks } from '@/builder'
import { FullWidthComponent } from '@/blocks/sections/fullWidth/component'
import { HeadingLeaf } from '@/blocks/leaves/heading/component'

export const components = fromPayloadComponents({ fullWidth: FullWidthComponent, heading: HeadingLeaf /* … */ }, blocks)
```

Each component gets the props it always got: `{ id, blockType, blockName, ...fields }`. `loadLayoutData` loads uploads and relationships (one level deep), and missing fields get their `defaultValue`. A field someone cleared (`null` or `''`) stays empty, as in Payload. Each slot arrives under its field name as an array of Payload-shaped blocks, so `<RenderLeaves blocks={content} />` keeps working. The component also gets a `builder` prop (see below).

- **Components that take `{ block, context }`** instead of the fields as props: add `{ props: (block, context) => ({ block, context }) }` as the third argument. `context` is the page data. See [Page data](./server-blocks.md#page-data-and--block-context--components).
- **Components that load data** (async server components, or components that import Payload): leave them out of this client-safe map and put them in the server map. The canvas renders them on the server. See [Server components in the canvas](./server-blocks.md#server-components-in-the-canvas). A section whose file imports such a component (through its own `RenderLeaves`) goes in the server map too.

**5. Keep your page route.** The site renders `page.layout` with its own `RenderBlocks`, as before. Canvas edits are in that field right after each save.

## How the builder edits a Payload blocks field

- **One field.** When the builder opens a page, it reads the stored blocks (`depth: 0`) into the editor. Each save writes them back to the same field through Payload's Local API, as the editor's user (`overrideAccess: false`). Payload's field hooks, validation, access, versions and locales run once per save, as for a save in Payload's editor. Opening the builder saves nothing, and neither does a save that changes nothing (an edit undone before the save, or a value set to what it was): the builder writes only when the blocks would store something new, so it makes no draft version.
- **Nothing lost.** A round trip keeps every stored value: fields the inspector does not show, unknown keys, `null` and empty values, block ids and order, `blockName` (the block's name in the builder), array rows with their ids, groups, nested blocks fields inside groups and arrays, and upload and relationship ids. No HTML is read back and no defaults are added. Data the builder cannot keep exactly (a block type without a builder block, two blocks with one id) is not changed: the builder refuses to open the page (422) and says why. Payload's editor still opens it.
- **Saves from elsewhere win.** A save from Payload's editor, the REST API or the Local API is the stored truth. An open builder shows it at once and replays its own unsaved edits on top, after every such save until the builder saves.
- **Copied rows.** Rows pasted from another page or inserted from a saved section get new ids. The page keeps its own row ids through remove, save, undo and save.
- **Hooks.** After each save the builder reads the stored blocks again. What Payload's hooks stored becomes the builder's state at once: changed values and also added, removed or moved blocks. Edits made while the save ran stay on top. So a later edit or undo keeps what the hooks did.
- **Old forms.** A form that loaded the page before its blocks last changed (the builder's settings drawer, a second tab) sends the blocks back as it loaded them. When the form did not change them, the save keeps the newer blocks. When it did, the save is refused (409, "Not saved. … changed Layout after you opened this form"), also when the same person made both changes.
- **Publish, revert and restore** work on the same field. Publish stops if pending edits cannot be saved. Revert and restore require read access to every source value and update access to the blocks field. Payload's own version restore also updates an open builder after the transaction commits.

## Limits of a Payload blocks field

- **One language in the builder.** The builder edits the default locale. Translations stay in Payload's editor, and a canvas save keeps every other locale's values.
- **No builder-only block data.** A Payload block has no place for Tailwind classes, animations, bindings or hidden blocks. The builder turns off the Styles and Motion tabs, Copy, Paste and Reset styles, and "Hide", also for blocks whose definition sets `styles: true` for JSON layouts. The Content tab says why ("this page keeps only the content of each block"). The editor refuses a change that carries such data before it shows it, and the server refuses it too (422): nothing of it is saved. The library lists only the sections and saved sections the field can store.
- **No templates.** Templates hold builder JSON layouts. The plugin refuses `templates: true` on a collection whose builder field is a `blocks` field.
- **Access.** The live session holds every value of the blocks, also values not saved yet. Payload's field `access.read` decides on those values themselves: stored ones and the open session's. A user who may not read one of them, or may not update the blocks field itself, cannot open, change or save the page in the builder or through MCP (403). The check runs on every request, and an open event stream checks each event before it goes out, against the values that event carried when it was sent: when the user may not read one, the stream ends instead. A reconnect gets the current state, never old changes. They edit in Payload's editor, which keeps the hidden values.

## Copying into a builder JSON field (opt-in)

Copy the content into a builder field of its own only when you want what a Payload block cannot hold: Tailwind classes, animations, bindings, hidden blocks, translations in the builder, or templates. The copy is one-way. After it, the builder field is the page's content, and the old field stays only until you remove it.

Give the builder a field of its own (`field: 'builderLayout'`), then convert the content:

**Convert the content.** Run a dry run first. It writes nothing and lists what it would do:

```ts
// scripts/migrate-blocks.ts
import config from '@payload-config'
import { formatMigrationReport, migrateBlocksField } from 'payload-canvas'
import { getPayload } from 'payload'

const payload = await getPayload({ config })
const report = await migrateBlocksField(payload, {
  collection: 'pages',
  from: 'layout',
  to: 'builderLayout',
  dryRun: !process.argv.includes('write'),
})
console.log(formatMigrationReport(report))
process.exit(0)
```

```bash
pnpm payload run scripts/migrate-blocks.ts         # dry run
pnpm payload run scripts/migrate-blocks.ts write   # convert
```

`payload run` drops `--flags`, so the script reads a plain word. The report gives:

- counts for documents and versions,
- the block types without a definition (left out),
- the fields with data that no definition has (left out),
- the layouts that need a fix in the builder (for example a select value that is no longer an option).

Close every builder tab while it runs. An open builder keeps its own copy of the layout and saves it again.

- Every document, every draft and every version is converted in place. No new versions are made, `updatedAt` and `createdAt` stay (the writes pass `updatedAt: null`, which every Payload adapter reads as "keep"), and the old field never changes.
- Field values: a stored `null` of a field with a `defaultValue` stays `null` (the field was cleared, so the default does not come back). A field with no key in the old data gets its default, as a new block does.
- A second run skips documents whose builder field has content. `overwrite: true` converts them again (unchanged results are skipped).
- After a real run it refreshes the documents' "Used in" records (`backfillReferences`), because its writes skip the save hook.
- It writes through the database adapter (`updateOne`, `updateVersion`), so no hooks run. It compiles the CSS itself. Tested on Postgres. On MongoDB it converts the documents but not the versions.
- Options: `where` (only some documents), `versions: false`, `overwrite`, `blocks` (default: the plugin's blocks), `log`.

**Render pages with the builder.** Change the page route to `RenderLayout` with `page.builderLayout` and `page.builderLayoutCss` (see [step 7 of Install](./install.md#the-pages-of-the-site)). Pass your wrapped `components` to `RenderLayout` and to `BuilderCanvas`.

**Keep the old field out of Publish, and remove it later.** Payload publishes the whole document. Without more setup, **Publish** in the builder would also publish the old field's latest draft (for example an edit someone made in the Edit view after the migration). List the old field in `legacyFields`:

```ts
websiteBuilder({
  collections: { pages: { field: 'builderLayout', legacyFields: ['layout'], url: (doc) => `/${doc.slug}` } },
  // …
})
```

Then **Publish** in the builder sends the old field's published value with the publish, so the site keeps it. The newer draft of the old field stays in the version history, but it is no longer the latest draft. A document that was never published has no published value to keep, so its old field goes live as it is. Publishing from the Edit view or the REST API is not changed. Remove the field and its name in `legacyFields` once every page renders from the builder. The migration report reminds you of this option.

## Slots and existing components: the trade-off

A component that renders its children itself (`<RenderLeaves blocks={content} />`) works as it is: the site shows the same HTML. In the editor you can select, move and edit the block, and you can edit and move its children in the outline and the inspector. On the canvas you cannot click or drag those children, because your renderer does not give their elements the builder's block ids.

To make the children editable on the canvas, render the slot with `PayloadSlot`. In the builder it renders the builder's children (each with its block id) in an element that takes the slot's drop attributes. Outside the builder it renders your old code:

```tsx
import { PayloadSlot, type PayloadBlockProps } from 'payload-canvas/react'

export function TwoColumnComponent({ leftColumn, rightColumn, builder }: PayloadBlockProps<TwoColumnBlock>) {
  return (
    <div className="grid gap-10 md:grid-cols-2">
      <PayloadSlot builder={builder} name="leftColumn" className="space-y-8">
        <RenderLeaves blocks={leftColumn} />
      </PayloadSlot>
      <PayloadSlot builder={builder} name="rightColumn" className="space-y-8">
        <RenderLeaves blocks={rightColumn} />
      </PayloadSlot>
    </div>
  )
}
```

The `builder` prop holds `mode`, `className`, `slots` (rendered children by slot name) and `partAttributes`. In the canvas, the adapter puts the block id on your component's first element. It adds no wrapper element, so the layout stays as on the site: container rules such as `space-y-8` and `divide-y` reach your elements. A component that renders nothing gets a small placeholder.

## Limitations

- **Classes in the editor.** Your components' own Tailwind classes come from your site's CSS, which the canvas layout imports ([step 6 of Install](./install.md#the-canvas-route)). A canvas route without that import has CSS only for the block elements' classes.
- **Server components that load data** render on the server for the canvas, through the canvas server action ([Server components in the canvas](./server-blocks.md#server-components-in-the-canvas)). Without the action, the canvas shows "Name: no preview in the editor", and the block stays selectable. Their output updates after a short wait (250 ms after the last change, plus the request), not at once. Data that changes somewhere else shows when the editor opens again.
- **Custom admin components** on fields (a custom `Field`) need Payload's form, so the inspector shows the default input for the field type. `fromPayloadBlocks` lists them in a warning.
- **Conditions** that read the document, the user or several fields are not converted: the field always shows (also listed in a warning). Function `defaultValue`s of block fields do not run in the builder. `validate`, field hooks and field `access` do run: see [Validation, hooks and access on block fields](./custom-blocks.md#validation-hooks-and-access-on-block-fields).
- **Loaded data** is one level deep. A component that needs deeper data loads it itself.
- **Blocks fields inside a group, a named tab or an array** stay props, edited as JSON. With a Payload blocks field as the builder field, localized fields inside blocks keep every locale, and the builder edits the default locale. A copied JSON layout does not support localized block fields.
- A Payload slug `list` with an `items` array is read as the old built-in list (`normalizeLayout`). Use `prefix` to avoid that.
