# References and Used in

A layout is one JSON value, so Payload cannot see which images and documents a page uses. The plugin keeps a list of them in a hidden field. With it, Payload shows where a media file is used, refuses to delete a file that a page still uses, and gives search and sitemap code clean relation data.

What the plugin adds:

- **A hidden `builderRefs` field** on every builder collection, the templates collection and the saved sections collection. It is a polymorphic `relationship` field with `hasMany`. It points at every collection the blocks can reference: the `relationTo` of upload and relationship props, the collections of link fields, and the upload collections when a block has a rich text prop.
- **A save hook** that fills the field from the layout on every save that sends the layout: the live session's draft saves, publish, the Edit view, the REST API and the Local API. The field is server-owned. The hook ignores values that clients send. A save without the layout keeps the stored list.
- **"Used in"** on the media collection: a "Used in" section in the edit view lists the pages, posts, templates and sections that use the file, one Payload `join` field per builder collection (`usedInPages`, `usedInBuilderTemplates`, …). Empty lists are hidden. The REST and Local APIs return the same join fields.
- **Delete protection** on the media collection: deleting a file that a builder document still uses fails with "This document is still used by Home (Pages), About (Pages) and 3 more. Remove it from those documents first." The edit view, the list view's bulk delete and the API all show this message.

What counts as a reference:

- Upload and relationship props, also inside groups, arrays, blocks fields and named tabs. Nested slots and hidden blocks count.
- Link groups (`linkField()`) of type "Page or document". A URL link that still holds an old document choice does not count.
- Upload, relationship and internal link nodes in rich text props.
- Not bindings: a bound prop reads the rendered document at runtime, so it has no fixed ID. The prop's own value (its fallback) counts.
- IDs of documents that do not exist are left out, so a save never fails on a deleted image.

Which version counts. Collections with drafts have two states. The delete protection checks both the published document and the latest draft. "Used in" in the admin shows the latest drafts. When a draft no longer uses a file but the published page still does, the delete is refused, but "Used in" does not list that page. Publish the page, then delete the file.

Options:

```ts
websiteBuilder({
  // ...
  references: {
    field: 'builderRefs',          // name of the hidden field
    usedIn: ['media', 'forms'],     // collections that show "Used in"; default: the upload collections the blocks use
    protectDelete: ['media'],       // collections that refuse to delete used documents; default: the same upload collections
    maxListed: 5,                   // how many documents the error message names
  },
})
```

- `references: false` turns all of this off.
- To delete a used document anyway, pass the context flag: `payload.delete({ collection: 'media', id, context: { builderForceDelete: true } })` (`FORCE_DELETE_CONTEXT` from `payload-canvas`). Postgres removes the deleted document from every `builderRefs` list.
- `findReferrers(payload, { relationTo: 'media', value: id })` from `payload-canvas` returns the builder documents that use a document (published and latest draft), for your own checks.
- Search and sitemaps can query the field like any relationship: `where: { builderRefs: { equals: { relationTo: 'media', value: id } } }`.

**Existing documents.** Documents saved before this version have an empty list until their next save. To fill them now, run the backfill once:

```ts
// scripts/backfill-references.ts — run with `pnpm payload run ./scripts/backfill-references.ts`
import { getPayload } from 'payload'
import config from '@payload-config'
import { backfillReferences } from 'payload-canvas'

const payload = await getPayload({ config })
console.log(await backfillReferences(payload))
process.exit(0)
```

It writes only the `builderRefs` field of each document and of each latest draft, through the database adapter: no hooks run, no new versions, and `updatedAt` does not change. It skips documents that are already right, so you can run it again.

**Database schema.** The field adds rows to the builder collections' `_rels` tables (and their version tables). In development, `pnpm dev` pushes the change. Before a production deploy, create a migration with `pnpm payload migrate:create`.

## Array row labels

The inspector names each array row by its content: "Sales team (sales)" for a dropdown option, "email: ada@example.com" for a key and value, the heading of a slide. It reads the row's text fields in this order of names: label, title, name, heading, question, text, value, url, href, slug, email, caption, alt. Then it takes the first text field, also inside groups. A row without text gets "Item 1" (the field's singular label and the row number from 1).

The same rule is public, so Payload's own admin can name rows the same way:

- `rowLabel(row, fields, index, singular?)` from `payload-canvas/core` returns the label as text.
- `ArrayRowLabel` is a RowLabel component for any Payload array field: `admin: { components: { RowLabel: 'payload-canvas/client#ArrayRowLabel' } }`. Run `pnpm generate:importmap` after you add it. The starter sets it on every array field without its own RowLabel (`src/admin/fields/rowLabels.ts`).
