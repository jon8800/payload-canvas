# Templates and binding

Templates let one layout render many documents, for example every post. Turn them on per collection:

```ts
websiteBuilder({
  collections: {
    pages: { url: (doc) => `/${doc.slug}` },
    posts: { templates: true, url: (doc) => `/blog/${doc.slug}` },
  },
  templates: { slug: 'builder-templates' },   // optional; this is the default
  // ...
})
```

What the plugin adds:

- A templates collection (`builder-templates`) with drafts and the builder. Each template has a target collection (`targetCollection`), a "default for this collection" checkbox (`isDefault`), optional `conditions` with a `priority`, and a sample document for the editor preview (`previewDocument`).
- A `template` relationship in the sidebar of every document in a collection with `templates: true`.

Which template a document uses:

1. Its own `template`.
2. Else the template with the highest `priority` whose `conditions` match the document. On equal priority the older template (by creation date) wins. The name never counts, so renaming a template does not change which one wins.
3. Else the most recently updated default template of its collection.
4. Else none.

Only published templates count (all templates in draft mode). Templates with an empty layout are skipped.

### Template conditions

`conditions` is a Payload `where` query against the document. Use it to give some documents their own default layout, for example featured products or posts in one category. The template's edit form shows it as condition rows: a field of the target collection, an operator and a value, in "or" groups of AND-ed rows (the same rows as a collection list's `where`). A date value can be relative to now (`"$now-30d"`). **Edit as JSON** takes any query, for example:

```json
{ "category": { "equals": "news" } }
{ "or": [{ "featured": { "equals": true } }, { "price": { "greater_than": 100 } }] }
```

- `loadTemplate` reads the collection's templates once (without their layouts). When some have conditions, it asks Payload whether the document matches, one query per template with conditions, all at the same time, on the stored document (the latest draft in draft mode). Without conditions it runs no such query. Then it loads only the chosen template. Every operator and field path of a Payload query works, for example `equals`, `not_equals`, `in`, `not_in`, `exists`, `greater_than`, `less_than_equal`, `and`, `or` and relationship paths such as `category.slug`.
- `priority` (a number in the sidebar, default 0, shown once the template has conditions) orders templates whose conditions match the same document: the highest wins. Equal priority: the older template wins.
- Empty conditions (`null` or `{}`) never match. A template with conditions can also be the default: then it is still the fallback for every document.
- A query that Payload refuses (an unknown field) counts as no match, and the error goes to the Payload log.
- The editor's notice on an empty document ("This page uses a template") runs the same code on the server (`GET /api/builder/live/:collection/:id/template`), with published templates and the document's latest draft.
- The conditions field is a custom admin component (`payload-canvas/client#TemplateConditionsField`). After you add `templates: true` to a collection, run `payload generate:importmap`.

## Bindings and dynamic blocks

- A **binding** connects a block prop to a document field: `bindings: { "text": "title", "image": "author.avatar" }`. Paths are dot paths from the document root. At render time the prop takes the document's value. A missing value falls back to the prop's own value. In the editor, the binding picker lists only compatible fields of the target collection, including one relationship hop.
  - Fields hidden only in the admin (`admin.hidden`, `admin.disabled`) and virtual fields count as bindable (0.6.34): a read gives them a value. A hidden virtual field with an `afterRead` hook is a good way to give a template a computed value, also in array rows. Only `hidden: true` fields (never sent by Payload) and the plugin's own fields are left out.
- The **Field** block (`field`) shows one field of the document by path, rendered by its type: rich text, an upload as an image, a date, a relationship's title, or text. Use it for the post body.
- The **Collection list** block (`collectionList`) lists the latest documents of a collection (`collection`, `limit`, `sort`, `excludeCurrent`, `offset`, `depth`, and the filters `filterField`, `filterBy`, `where` and `queryFilters` below). Its `item` slot is the design of one item and repeats for every document. Its `empty` slot shows instead when no document matches, for example a text "No posts yet". Blocks in the item bind to the item's fields, for example a heading with `bindings: { "text": "title" }` and a link with `bindings: { "link": "$url" }` (the item's URL from the collection's `url` option). The block offers the collections with a `url`; add data collections without pages (testimonials, team members) with the plugin's `listCollections` option. The site shows published documents only. It works on normal pages too, not only in templates.
  - In the inspector, the fields show under the headings **Filter**, **Sort and count** and **Pages**. **Sort** is a select of the collection's fields with a direction ("Newest first", "A to Z") and **Random order**. It stores the same `sort` text (`-publishedAt`, `$random`). Your own blocks can use the same controls: `admin.custom.builderSort: { collectionField: 'collection' }` on a text field, and `admin.custom.builderHeading: 'Filter'` for a heading above a field. A Payload `tabs` field with several tabs shows as a tab strip in the inspector (the tab stays chosen when you select another block with the same tabs); a `collapsible` with `admin.initCollapsed` starts folded.
  - `offset` skips documents after the sort (at most 100).
  - `depth` is `"1"` (default) or `"2"`: how deep the related documents of each item load. Use `"2"` to reach, for example, `categories.image`.
- The **Repeat** block (`repeat`) repeats its `item` slot per row of an array or hasMany field. See "Repeat the rows of a field" below.

### Binding syntax

| Binding | Example | What it gives |
| --- | --- | --- |
| A path | `"title"`, `"author.name"` | The field's value. |
| `$url` | `{ "link": "$url" }` | The document's page URL (the collection's `url` option). |
| `<path>.$url` | `{ "link": "categories.0.$url" }` | The page URL of a related document: the first category of a post, `venue.city.$url` through two relationships. See "URLs of related documents" below. |
| A fallback chain | `"subtitle\|title"` | The first path that has a value. |
| Formatters | `"publishedAt\|date:en-GB:Europe/London"`, `"price\|currency:EUR"`, `"summary\|truncate:160"` | Text. See the table below. Put them after the paths: `"subtitle\|title\|uppercase"`. |
| A template string | `{ "text": "Read about {{title}}" }`, `"From {{price\|currency:EUR}}"` | Text with each `{{expression}}` filled in. A missing expression becomes empty. When every expression is missing, the prop keeps its own value. |
| `$item`, `$index` | `{ "image": "$item" }`, `"{{$index}}."` | Inside a repeat: the row value itself. Inside a list or repeat item: the item number, from 1. A number prop gets a number, a text prop text. |
| `$parent.<path>` | `"$parent.name"` | Inside a list or repeat item: the enclosing document (the page's document, the listed document, or the outer row). |
| `$page.<path>` | `"$page.title"` | Anywhere: the page's own document, also inside list and repeat items. |

A binding key that starts with `$attrs.` sets an HTML attribute instead of a prop: `$attrs.id`, `$attrs.ariaLabel`, `$attrs.data.<name>`, `$attrs.style.--<name>`. See [HTML attributes](./styling.md#html-attributes).

The syntax stops here: paths, `|` fallbacks, formatters and `{{ }}` templates. Nothing else will be added.

Formatters. In the inspector, a bound text prop and the Field block have a **Format** select with an input per argument, so editors never type them.

| Formatter | Arguments | Example | Gives |
| --- | --- | --- | --- |
| `date` | language, time zone (default `en`, UTC) | `date:en-GB:Europe/London` | `11 Sept 2026` |
| `number` | language | `number` | `1,200` |
| `currency` | currency code (default `USD`), language | `currency:EUR` | `€1,200` (whole amounts have no cents) |
| `label` | the text between values (default `, `) | `industry\|label`, `tags\|label:/` | The option label of a select or radio field instead of the stored value: `Retail and shops` for `retail`. A hasMany select joins the labels: `Easy walk, Family`. (0.6.35) |
| `uppercase`, `lowercase` | none | `uppercase` | `DESK LAMP` |
| `truncate` | length, then `words` to count words | `truncate:160`, `truncate:25:words` | The plain text (rich text too) cut to 160 characters (on a whole word) or 25 words, with `…` |
| `readingTime` | words per minute (default 200), text after the number (default `min read`) | `readingTime`, `readingTime:200:Min. Lesezeit` | `5 min read`: the time to read the text (rich text too), rounded up, at least 1 minute. Nothing for a text without words. |

`label` reads the field's options from `bindingRelations` (the `relations` that `loadLayoutData` reads from the Payload config, and the plugin sends to the canvas): fields of the document, of a related document (`author.role|label`), of an array row inside a repeat, and `$item` in a repeat over a hasMany select (`$item|label`, 0.6.36): the options come from the repeat's `path` field. `$page.` paths work at the top level of a template. An option without a label of its own, a field it cannot find, and the Field block's `format` show the stored values. It must be the first formatter.

After the first part of an expression, a name that is a formatter is always a formatter. So `"title|date"` formats `title`; it never falls back to a field called `date`. A field with a formatter's name works as the first path only: `"date|title"`.

URLs of related documents (`<path>.$url`):

- The URL comes from your `resolveLink`, called as for a link to that document: `{ type: 'reference', reference: { relationTo, value: doc } }`. So `resolveLink` is the site's "URL of a document" function, for pages and for `$url`.
- The renderer must know the related collection. A `{ relationTo, value }` value (a relationship to several collections) names it. For a relationship to one collection, `loadLayoutData` reads it from the Payload config (`bindingRelations` in `payload-canvas/core` maps each relationship and upload field to its collection, in groups, named tabs and arrays too) and gives it to the collection lists and repeats whose items need it. You pass nothing. The plugin sends the same map to the canvas.
- The related document must be loaded (list items load with `depth: 1`; use `depth: "2"` on the list for a relationship of a related document). An id alone gives no URL, and the prop keeps its own value.
- `$parent.` and `$page.` paths do not take `.$url`.

Expressions are not checked against the collection's fields when you publish. The inspector shows a fallback chain or a template string as text with a preview of its value. Add or change one in the layout JSON or through the MCP tools.

### Show a block only when conditions match

A block in a template, a collection list item or a repeat row can show only when its document matches conditions. In the inspector, **Show only when** at the end of the Content tab has condition rows: a field, an operator and a value. The field select lists the fields of the block's document (the template's collection, the listed collection, or the row), else the collection's fields from the Payload config. The rows in a group must all match. **Add "or" group** adds another group, and one matching group is enough. The block stores them as `visibility`:

```json
{
  "id": "b_sale01",
  "type": "text",
  "props": { "text": "On sale" },
  "visibility": {
    "match": "any",
    "conditions": [
      { "field": "onSale", "operator": "equals", "value": true },
      { "field": "price", "operator": "less_than", "value": 20 }
    ]
  }
}
```

| Operator | Shows the block when |
| --- | --- |
| `is_set`, `is_empty` | the field has a value, or not. `false`, `""`, `null` and `[]` count as empty. No `value`. |
| `equals`, `not_equals` | the field equals the value, or not. For a list (hasMany), any item or document id matches. A checkbox without a value counts as `false`. |
| `in`, `not_in` | the field equals one of the values, or none (`value` is a list). |
| `greater_than`, `greater_than_equal`, `less_than`, `less_than_equal` | the field and the value are numbers (or numeric texts) or dates, and the comparison holds. Any other value fails. |
| `like`, `contains` | the field's text holds every word of the value, or the value, in any case. |

- `field` is a path of the document, or `$index`, `$item`, `$parent.<path>` and `$page.<path>`.
- `"count": true` compares the number of items of the field instead of its value: a list's length, `0` for an empty value, `1` for any other value. For example `{ "field": "gallery", "operator": "greater_than_equal", "value": 3, "count": true }` (at least 3 photos). The inspector offers it under "Number of items" as "Gallery (count)", with operators such as "has at least".
- `"valueField"` compares with another field of the same document instead of a fixed `value`: `{ "field": "salePrice", "operator": "less_than", "valueField": "price" }`. A condition has `value` or `valueField`, never both. In the inspector, pick **Other field** next to the value.
- `match` is `"all"` (the default, left out) or `"any"`. With `"any"`, an entry can be a group `{ "all": [conditions] }` that matches when all its conditions match. So `{ "match": "any", "conditions": [{ "all": [a, b] }, c] }` means "(a and b) or c". This is how the inspector stores "or" groups.
- The inspector offers the operators that fit the field's type ("is after" for dates, "contains" for text, "includes" for hasMany fields) and a value input of the same type: a select's options, checked or not checked, a number, a date, or a document picker for relationships and uploads.
- A block that fails renders nothing on the site, and lists inside it load no documents. On the canvas it shows dimmed, like a hidden block. Without a current document (a normal page, outside list and repeat items) the conditions are not checked, and the block shows. The MCP tools return a `no-effect` warning for them there.
- The outline marks a block whose condition reads a field the collection does not have.

### Filter a collection list

A collection list can show only the documents related to the current document (the one a template renders). Set `filterField` to a field name and `filterBy` to one of three values:

| `filterBy` | The list shows | Payload query | Example |
| --- | --- | --- | --- |
| `current` (default) | documents whose `filterField` holds the current document | `{ [filterField]: { in: [doc.id] } }` | On a category template: the posts whose `categories` include this category. |
| `shared` | documents whose `filterField` shares a value with the current document's own `filterField` | `{ [filterField]: { in: values } }` | Related posts with a `category` in common. Products with the same `brand` text. |
| `linked` | the documents that the current document's `filterField` points to | `{ id: { in: values } }` | On a post template: the post's `authors`. |

- In the inspector this is one select, **Related to this page**, under the **Filter** heading. It lists the fields that relate the two collections in words ("Categories links to this page") and sets both props. It shows in templates, or when a filter is already set. Your own block gets it with `admin: { custom: { builderRelated: { collectionField: 'collection', modeField: 'filterBy' } } }` on the text field that stores the field name. `modeField` names the select that stores the mode.
- `values` are read from the current document with `getByPath`. Populated documents (`{ id }`), `{ relationTo, value }` pairs, strings and numbers all work, one value or many.
- With `shared` or `linked`, a current document without values shows an empty list. The plugin sends no query.
- On a normal page (no current document), a list with `filterField` shows nothing (its `empty` slot). The plugin sends no query. The same holds on the canvas for a template without a sample document; the editor still shows the item design once.
- `where` is a static Payload `where` query, AND-ed with the filter. For example `{ "featured": { "equals": true } }` or `{ "category": { "equals": "news" } }`. Only a plain object counts; anything else is ignored.
- The inspector edits `where` as condition rows: a field of the chosen collection, an operator in plain words ("is", "is any of", "is after", "has all the words", "is set") and a value. The operators and the value input follow the field's type: a select's options, checked or not checked, a number, a date, or a document picker (ids are stored). Rows in a group are AND-ed. **Add "or" group** stores `{ "or": [group, group] }`. `is set` and `is empty` store Payload's `exists`. **Edit as JSON** switches to the raw query. A query the rows cannot show (a group inside a group, an unknown operator) opens as JSON, so no part of it is lost. The stored value is the same Payload `where` object either way.
- A row's value can also come from elsewhere (the select next to the value): **Relative date** (`"$now-30d"`, see below), **URL parameter** (`"$query.<param>"`), and in a template **Page field** (`"$page.<path>"`, a field of the document the template renders; "This page" is its id). `listQueries` reads them when the list loads, on the site and on the canvas alike. Example: `{ "category": { "equals": "$page.category" } }` on a post template lists the posts of the same category. A page field with several values (hasMany) turns `equals` into `in`. A page field without a value makes the list empty, except with `not_equals` and `not_in`, which are then left out. A URL parameter that is not in the URL leaves its condition out, as `queryFilters` do. The canvas has no URL, so it leaves URL conditions out. In an "or", a group that matches nothing or has nothing left does not count. A JSON field of your own block gets the rows with `admin: { custom: { builderWhere: { collectionField: 'collection' } } }`, where `collectionField` names the sibling prop that holds the collection slug.
- Date values in `where`, `queryFilters` and a template's `conditions` can be tokens: `"$now"`, `"$now-30d"`, `"$now+12h"` (units `d` and `h`). They become ISO dates, rounded down to the minute. Example: `{ "createdAt": { "greater_than": "$now-30d" } }` lists documents from the last 30 days.

```json
{
  "type": "collectionList",
  "props": { "collection": "posts", "filterField": "categories", "filterBy": "current", "where": { "featured": { "equals": true } } }
}
```

Lists load with the visitor's access (`overrideAccess: false`). The site (`loadLayoutData`), the canvas and server blocks in the canvas build the same query (`listQueries`), so a template's canvas preview shows the list filtered by its sample document.

### Filter by the URL query

`queryFilters` filters a list by the page's URL query. Each URL parameter has one of two forms:

- A field path (the usual case): `{ "category": "category" }`. The field equals the URL value, so `?category=news` lists the documents whose `category` is `news`. The value goes to Payload as it is, so a relationship field takes a document id (`?author=12`), and `tags.slug` reaches into related documents.
- Values to `where` queries (for anything else): `{ "<param>": { "<value>": where } }`. Each `param=value` in the URL adds its `where`; unknown values are ignored.

```json
{
  "type": "collectionList",
  "props": {
    "collection": "posts",
    "queryFilters": {
      "category": "category",
      "tag": "tags.slug",
      "age": { "recent": { "publishedAt": { "greater_than": "$now-30d" } } }
    }
  }
}
```

- `?category=news&age=recent` lists the news posts of the last 30 days.
- Several values of one param are OR-ed: `?tag=css,react` or `?tag=css&tag=react`.
- Params are AND-ed with each other and with the list's other filters. Unknown params are ignored.
- The inspector edits the field-path form as rows: a URL parameter and a field of the chosen collection. **Edit as JSON** switches to the raw value. A value with the full form opens as JSON. A JSON field of your own block gets the rows with `admin: { custom: { builderQueryFilters: { collectionField: 'collection' } } }`.
- Pass the query to `loadLayoutData`: `loadLayoutData(layout, blocks, payload, { query: await searchParams })`. It takes `URLSearchParams` or a Next.js `searchParams` object. Without `query`, the filters are off.
- The canvas has no URL query, so it shows the list without these filters.
- Filtered URLs show the same page with fewer items. Set `robots: { index: false, follow: true }` (`noindex, follow`) in the route's metadata when the URL has a filter param, so search engines index only the unfiltered page.

### Picked documents, random order and pages

| Prop | What it does |
| --- | --- |
| `ids` | Picked documents, in the order you pick them. A relationship (hasMany) to the collections the list can show (with a `url`, and `listCollections`) when the plugin knows them, else a list of ids. The list shows only these, up to 100. `limit`, `sort`, `offset` and `paginate` do not apply; the other filters still do. A pick from another collection than `collection` is left out. |
| `sort: "$random"` | Shuffles the newest 100 matching documents, then applies `offset` and `limit`. `loadLayoutData` picks a new seed per call, so a cached page shuffles once per cache build. Pass `randomSeed` to fix the order. The canvas keeps one order while you edit. Two random lists on a page get different orders. |
| `paginate: "pages"` | Shows `limit` documents per page and page links under the items: `?page=2`, `?page=3` (`PAGE_PARAM`). The links keep the rest of the URL query (filters, other lists' pages), and page 1 has no page param. Seven pages or fewer: a link to each. More: the first, the last and the pages next to the current one, with a gap between (`1 … 4 5 6 … 20`; `pageWindow`). Pass the query to `loadLayoutData` (`query`), as for `queryFilters`, and the page's path (`path: '/guides'`): the links then start with the path, and page 1 is the bare path (`/guides`). Without `path` the links are relative, and page 1 with no other query values is `?`. `offset` does not apply. |
| `pageParam` | The URL parameter of the page number. Empty: `page`. Give each paginated list on one page its own (`reviewsPage`), so they page apart. Letters, digits, `_` and `-`; any other value counts as `page`. |
| `pagerLabel` | The name of the page links for screen readers (`aria-label` of the `<nav>`). Localized, default "Pages". |
| `prevNext` | Newer and Older links before and after the numbers (0.6.35): `none` (default), `hide` (left out on the first and last page) or `disable` (a `<span aria-disabled="true">` there, so the row keeps its shape). They link to the page before (`rel="prev"`) and after (`rel="next"`), with `pageParam` and with `pagePath` alike, and carry `data-page-step="prev"` or `"next"`. |
| `prevLabel`, `nextLabel` | Their texts. Localized, default "Newer" and "Older". |
| `paginate: "more"` | A **Load more** button under the items instead of page links (0.6.38). The list shows `limit` items, and each press shows `limit` more in place, with no page load. See **Load more** below. |
| `moreLabel` | The button's text. Localized, default "Load more". |
| `moreStatus` | What screen readers hear after a press. `{count}` is the number just shown, `{shown}` the number shown in all, `{total}` the number in the list. Localized, default "{count} more shown, {shown} of {total}". |

- Style the links as parts (`partClassName`, the **Style target** select): `pager` is the `<nav>` around the links (a new list starts with `flex flex-wrap gap-2`), `pageLink` is each link, `pagePrev` and `pageNext` the Newer and Older links (`aria-disabled:opacity-40` styles a disabled one). `ListPages` carries their addresses as `previous` and `next`. The current page has `aria-current="page"`, so `aria-[current=page]:font-bold` styles it. A gap is `<span data-page-gap aria-hidden="true">…</span>`: style it with `[&_[data-page-gap]]:` classes on `pager`.
- With page links, the list renders a wrapper without classes that holds the items (with the block's classes) and then the `<nav>`, so a grid of items never takes the pager as a cell.
- The page links are `<a href>` links, so search engines can crawl every page. Give `?page=N` pages their own canonical URL (with the page), not the first page.
- With `RenderLayout`'s `linkComponent` set (0.6.33), the page links are `next/link` links: a click loads the next page without a full reload. The page keeps its scroll position, and then the top of the list scrolls to the top of the screen (0.6.36: also when the page number is in the path, `/blog/page/2`, and the new page is another route). A sticky header keeps its room with `scroll-margin-top` on the list (`scroll-mt-24`) or `scroll-padding-top` on the page. A router that falls back to loading the whole page still lands at the list (the request waits in `sessionStorage` for 10 seconds). Without `linkComponent`, and on the canvas, they are plain `<a href>` links, and the browser opens the new page at the top.
- Two paginated lists on one page share `page` unless one sets its own `pageParam`.
- On the canvas a paginated list shows page 1 with its links.
- Lists inside hidden blocks (hidden by hand or by visibility conditions) send no query on the site. The canvas shows hidden blocks dimmed, so it loads their lists.
- After `loadLayoutData`, a paginated list carries its links as the runtime `$pages` prop (`LIST_PAGES_PROP`, type `ListPages`: `current`, `totalPages` and `links`). A custom collection list component can render them its own way.

**Page numbers in the path** (0.6.33). For addresses such as `/blog/page/2`, with page 1 at `/blog`, give `loadLayoutData` the pattern and the page number the route read from its path:

| Option | What it does |
| --- | --- |
| `pagePath` | The address of page N, with a `{page}` token (`PAGE_TOKEN`): `'/blog/page/{page}'`. A value without the token is ignored. |
| `currentPage` | The page number from the route's path (`2` for `/blog/page/2`). With `pagePath` and without `currentPage`, page 1. The `?page=` query is ignored then. |
| `path` | Page 1 (`'/blog'`), as before. Without it, page 1 is the pattern with `1`. |

```tsx
// app/(site)/blog/page.tsx shows page 1; app/(site)/blog/page/[n]/page.tsx shows the others.
import { notFound } from 'next/navigation'
import { loadedLists, loadLayoutData } from 'payload-canvas/react/server'

export default async function BlogPage({ params, searchParams }: { params: Promise<{ n: string }>; searchParams: Promise<Record<string, string>> }) {
  const n = Number((await params).n)
  if (!Number.isInteger(n) || n < 2) notFound() // page 1 lives at /blog
  const layout = await loadLayoutData(page.layout, blocks, payload, {
    path: '/blog',
    pagePath: '/blog/page/{page}',
    currentPage: n,
    query: await searchParams,
  })
  // A page past the last one: a real 404.
  const pages = loadedLists(layout).find((list) => list.pages)?.pages
  if (pages && pages.current > Math.max(pages.totalPages, 1)) notFound()
  return <RenderLayout layout={layout} blocks={blocks} linkComponent={Link} />
}
```

- Only the lists that use the `page` parameter take the path addresses (the path holds one page number). A list with its own `pageParam` keeps `?<param>=N`, on the current address: `/blog/page/3?reviewsPage=2`.
- The links keep the rest of the query (`/blog/page/2?category=news`) and never carry `?page=`.
- Filter links go to `path` (page 1) when a filter changes.
- The canvas has no address: it shows page 1 with `?page=N` links.
- `loadedLists(layout)` gives each paginated list's `pages` (`current`, `totalPages`), so the route can send a 404 for a page past the last.

**Load more** (0.6.38). `paginate: "more"` (**Page links** > **Load more button** in the inspector) shows the first `limit` items and a button under them. Each press shows the next `limit` items in the same list:

- Every matching document (up to `MAX_MORE_ITEMS`, 200) is in the page. The ones not shown yet are hidden with a scoped `display: none`, so search engines read them all, and lazy pictures in them load only when they show. A press needs no request, and the items' client components stay as they are. For longer lists, use page links.
- Focus moves to the first new item (it gets `tabindex="-1"` when it cannot take focus), and a polite status line (`<output>`, visually hidden) reads `moreStatus`. The button goes once every item shows.
- The new items come in smoothly (0.6.39), by `moreReveal` (**New items come in**): `rise` (the default) fades each new item in and lifts it a little (1rem), in reading order (row by row, as the grid places them, so CSS `order` and dense grids stagger the way the eye reads), 40 ms apart and at most eight steps, so a big batch never waits; items below the screen start with the last step. At the same time the list's bottom edge sweeps down to its new height (a `clip-path` on the list) and the button box rides that edge from where it was, with the same timing, so nothing jumps. `fade` does the same without the lift; `none` shows them at once. Under `prefers-reduced-motion: reduce` every reveal is instant.
  - It runs on the Web Animations API on top of the item's own styles: the lift is added to the item's own `translate` (`composite: "add"`), so an item that already moves as it scrolls in keeps doing so, and nothing is left on the item afterwards.
  - Tune it with CSS variables on the list (its classes) or any ancestor: `--more-duration` (`400ms`), `--more-stagger` (`40ms`), `--more-distance` (`1rem`) and `--more-ease` (`cubic-bezier(0.16, 1, 0.3, 1)`). `--more-duration: 0ms` turns the motion off.
  - While an item enters it carries `data-entering` and `--more-index` (its step in the stagger, from 0), for extra styling of your own (`[data-entering] img { filter: blur(4px) }` with a transition, for example).
  - The page does not move: focus moves with `preventScroll`, and the button box has `overflow-anchor: none`, so the browser's scroll anchoring never follows the button down. Only when the first new item is wholly below the screen does the page scroll it into view, smoothly (at once under reduced motion).
- The address follows: after a press it reads `?page=3` (the list's `pageParam`, or the page in the path with `pagePath`), through `history.replaceState`, so a reload or a shared link shows the same items. On the canvas the address never changes.
- Without JavaScript the button is an `<a href>` to the address with one batch more (`?page=2`), and the server renders that many. After hydration it is a `<button type="button" aria-controls>`. Both carry `data-load-more`.
- Parts: `loadMore` is the button; `pager` is the box around it (the same part as the page links' `<nav>`).
- The list hides items by element, `limit` times the number of blocks in the item slot. Make the item one block (a stack), so each item is one element. With `as: "none"` there is no element to hide in: the list renders only the shown items and the button is a link.
- After `loadLayoutData` the list's `$pages` carries `more` (`ListMore`: `shown`, `batch`, `total`, and `hrefs`, the address for each number of batches). A custom component (a grid that places its items itself) reads the counts there. `loadedLists` gives every loaded document, shown or not.
- Give `?page=N` addresses of a "Load more" list the page's own canonical URL (without the page): they hold the same items.

**ItemList JSON-LD.** `loadedLists(layout)` reads the collection lists of a layout after `loadLayoutData`, with the documents each one shows, in order: `{ blockId, collection, docs }[]`. It sends no query. Hidden lists are left out. Build your structured data from it:

```ts
import { loadedLists, loadLayoutData } from 'payload-canvas/react/server'

const layout = await loadLayoutData(page.layout, blocks, payload, { query: searchParams })
const itemLists = loadedLists(layout).map((list) => ({
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  itemListElement: list.docs.map((doc, i) => ({ '@type': 'ListItem', position: i + 1, url: urlOf(list.collection, doc) })),
}))
```

### The tag around the items (`as`)

The collection list and the repeat block take `as` (0.6.17 for the list, and for `ul` and `ol` on both), in the inspector's **Tag** select:

| `as` | What renders |
| --- | --- |
| `div` (default) | A `div` with the block's classes around the items. |
| `ul`, `ol` | A list with the block's classes. Make the item's block a stack with the tag `li`. |
| `none` | No element. The items are direct children of the parent block: the cells of a grid, the slides of a carousel, the cards of a container block of your own. The block's own classes and animations do nothing. The "When empty" slot keeps its own element, and the page links follow the items. On the canvas the list is an element with `display: contents` and `data-builder-contents`, so the editor still selects and outlines it. |

Container blocks that number or measure their children can use two helpers from `payload-canvas/blocks/client` (client-safe) and `payload-canvas/react`:

- `listChildren(element)` returns the element's children, with the children of each canvas box (`data-builder-contents`) in its place. The canvas and the site give the same list. `LIST_CHILDREN_SELECTOR` is the same rule as a selector for `:scope` (Embla's `slides` option). The built-in carousel uses it for a list with `as: "none"`.
- `countSlotItems(blocks)` counts the items a slot shows from the data: each block counts once, a list with `as: "none"` counts as its loaded documents or rows. Hidden blocks count only with `{ includeHidden: true }`. Use it to render counts on the server (a deck's depth, the carousel's first dots).

### Repeat the rows of a field

The **Repeat** block (`repeat`) repeats its `item` slot once per row of a list field of the current document. Use it for an array field (FAQs `faqs: [{ question, answer }]`, plans `plans: [{ name, price }]`), a hasMany upload (a gallery), a hasMany relationship (the authors of a post) or a hasMany text or select field (tags).

| Prop | Type | What it does |
| --- | --- | --- |
| `path` | text, required | The field, as a dot path in the current document, for example `faqs` or `gallery`. `$parent.` and `$page.` paths work too. |
| `limit` | number | The most rows to show. Empty shows every row. |
| `offset` | number | Rows to skip at the start. `1` skips the first photo. |
| `collection` | text (a select of the collections with a `url` when the plugin knows them) | For a relationship field: the related collection, so `$url` links to each document. A `{ relationTo, value }` row names its own collection. |
| `as` | select: `div` (default), `ul`, `ol`, `none` | `div` wraps the rows in a `div` that takes the repeat's classes; `ul` and `ol` in a list (see [The tag around the items](#the-tag-around-the-items-as)). `none` renders the rows with no wrapper, so they are direct children of the parent block: the cells of a grid, or the `li` items of a stack with `as: ul`. With `none`, the repeat's own classes and animations do nothing. On the canvas a `none` repeat is an element with `display: contents`, so the editor still selects and outlines it. |

Blocks in the `item` slot bind to the **row**:

- An array row's fields by name: `question`, `price`, and `id`, the id Payload gives every row (the binding picker offers it as "Row ID").
- A related document's fields: `title`, `name`, `url` (uploads), and `$url` when `collection` is set.
- `$item`: the row value itself. Bind an image's `image` to `$item` in a list of uploads, or a text's `text` to `$item` in a hasMany text list.
- `$index`: the row number, from 1. Bound to a number prop it is a number; a text prop gets text (`"2"`).
- A block that renders on the server in the canvas (`createCanvasServer`) gets the row's values too (0.6.33): the canvas sends it with the item's bound values in place of its bindings, so each row previews its own `$index`, `id` and fields.
- `$parent.<path>`: the enclosing document, for example `"Photos of {{$parent.name}}"`. `$page.<path>`: the page's document.

```json
{
  "type": "repeat",
  "props": { "path": "gallery", "offset": 1 },
  "slots": { "item": [{ "type": "image", "bindings": { "image": "$item" } }] }
}
```

- The current document is the template's document, the listed document inside a collection list item, and the row inside another repeat.
- Without a current document (a normal page), the site shows nothing. The canvas shows the item design once.
- On the canvas, the first row is the editable one. The other rows are repeats (`data-builder-repeat`), as in a collection list. In the inspector, the field picker for `path` offers array and hasMany fields, and blocks in the item bind to the row's fields, `$item`, `$index`, `$parent` and `$page`.
- After `loadLayoutData`, a repeat outside list items carries its rows as the runtime `$items` prop, like a collection list. A layout walker can read them there. A repeat inside a collection list item expands at render time, once per listed document.
- Load the document with `depth: 1` (or more). Then relationship and upload rows are documents, not IDs. An ID row still gives `$item` and `$index`, but no fields.

## Render a document through its template

```tsx
import { RenderLayout } from 'payload-canvas/react'
import { loadLayoutData, loadTemplate } from 'payload-canvas/react/server'

// depth: 1, so bound uploads and relationships are documents, not IDs
const { docs } = await payload.find({ collection: 'posts', where: { slug: { equals: slug } }, limit: 1, depth: 1, draft })
const post = docs[0]
if (!post) notFound()

const found = await loadTemplate(payload, { collection: 'posts', doc: post, draft })
if (!found) notFound()   // or render a fallback

const context = { collection: 'posts', doc: post }
const layout = await loadLayoutData(found.layout, blocks, payload, { draft, context, resolveLink })

return <RenderLayout layout={layout} css={found.css} context={context} blocks={blocks} resolveLink={resolveLink} />
```

- `loadTemplate(payload, { collection, doc, templatesSlug?, draft? })` returns `{ template, layout, css }` or `null`. Without `draft` it uses published templates only. The document needs its `id` for template conditions.
- `loadLayoutData(layout, blocks, payload, { draft, context, resolveLink, user, query })` resolves bindings, visibility conditions and Field blocks against `context`, gives repeats their rows, loads collection lists, and loads upload and relationship props. `query` is the request's URL query for `queryFilters`. Pass the same `context` to `RenderLayout`.
- `getByPath(doc, path)` and `resolveBindings(layout, context, blocks)` from `payload-canvas/core` do the same work for a custom renderer.
