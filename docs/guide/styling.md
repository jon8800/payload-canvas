# Styling

## Styling

- **Classes.** Each block stores Tailwind v4 classes in `className`. Variants use normal Tailwind syntax: `md:flex-row`, `hover:bg-primary`, `dark:text-white`.
- **Styles panel.** Visual controls for layout, spacing, size, position, typography, background, border and effects read and write classes. Size → **More sizing** → **Focus** sets `object-position` for an image or a video: a 3 x 3 grid (`object-top-left` … `object-bottom-right`) and an input for any other value (`25% 75%` writes `object-[25%_75%]`). Effects → **Backdrop blur** sets `backdrop-blur-*` (`none`, `xs` … `3xl`, or a value such as `[2px]`). Both are new in 0.6.18. Layout → **Pin** (0.6.23), "While the parent scrolls", writes `sticky`, a top offset and `self-start` at the edited breakpoint in one step. **Pin top** takes `0`, a spacing step (`24`), a length (`5rem`) or a variable (`--header-height` writes `top-[var(--header-height)]`). Pin at `lg` to pin from 1024 px up only; turn it off at a breakpoint where a smaller one pins, and it writes `static` and `self-auto` there. Core helpers: `pinAt`, `setPin`, `pinTopValue`. The screen-size icons in the top bar (All screens, Phone, Large phone, Tablet, Laptop, Desktop, Wide screen) size the canvas and pick the breakpoint the panel edits (`base`, `sm`, `md`, `lg`, `xl`, `2xl`), as in Webflow. The **State** select (Default, On hover, On focus, While pressed) sets the state. The first row of the panel shows the screen size the controls edit (its icon, its name and, above All screens, its width range and prefix, such as "Tablet 768 px and up `md:`"), the **State** select and a **?** button that explains the label colours: blue is set for this screen size and state, amber is inherited, and a dot after a label means a wider size sets its own value. What the controls edit shows above that row: the **Style target** select for a part, or the class banner while you edit a class.
- **The Classes field**, in the **Code** section at the bottom of the Styles tab, holds every class the controls do not show. The section is closed by default, and its heading counts the classes ("3 classes"), so a closed section still shows that a block has some. [Editable classes](#editable-classes) are solid chips: click one to edit that class. Other classes (`dark:pt-4`, a code `@utility` class) are quiet chips in monospace: click one to change it, or × to remove it. Classes that a control shows (`p-4`, `md:flex`) have no chip. The input at the end adds any class, with suggestions. The "⋯" at the end of the Code heading has **New class from these styles…**, **Import from the site's CSS** and **Edit as text** (the whole class list as one text box).
- **Hide a block.** The inspector's **Advanced** tab has **Hide at all screen sizes** (`block.hidden`): the site does not render the block. To hide it at some sizes only, use Styles → Layout → **Display** → **Hidden** at a breakpoint. Hidden at `md` writes `md:hidden`: the block hides at `md` and wider. To hide it only on small screens, set Hidden at **All sizes** and a display at `md`: `hidden md:flex`.
- **Site classes.** The **Classes** field in the Styles panel suggests your CSS entry's own static `@utility` classes (`type-h2`, `btn-primary`, `glass`) before Tailwind's classes. When the input gets the focus, it lists them by group, without the ones the block has. Typing filters them by class name or label. After a typed variant such as `md:`, the input lists them again, and the picked class gets the variant, as when you type it. A site class on the block shows its label next to the class name, and its tooltip shows the rule's CSS. A comment right above the rule sets a label and a group: `/* @canvas Buttons: Primary button */` (group "Buttons", label "Primary button") or `/* @canvas Primary button */` (a label only). Without a comment the class shows by its name. Classes from the files the entry imports count too, but not from packages in `node_modules`, and not functional utilities such as `tab-*`. `getStyleTokens()` returns them as `siteClasses` (`{ name, label?, group?, css }`). The MCP tool `listBlocks` and the assistant's prompt list them, so agents use the site's look.

  ```css
  /* @canvas Buttons: Primary button */
  @utility btn-primary {
    background: var(--color-brand);
    color: var(--color-ground);
  }
  ```

- **Theme tokens.** Classes compile against your CSS entry, so tokens from your `@theme` work: `bg-primary`, `font-heading`, `rounded-card`. The Styles panel lists your colors, fonts and sizes.
- **In the editor.** The canvas compiles the classes in the browser with Tailwind's own compiler. A new class shows at once.
- **On save.** The `beforeChange` hook compiles only the classes the layout uses and stores the CSS in `<field>Css` (`{ hash, css }`). The output holds the utilities, their `@property` and `@keyframes` rules, and the theme variables. It has no Preflight. `RenderLayout` writes it into a `<style>` tag, so the site does not need a Tailwind build of its own. If the site has one, import the same CSS entry in your site layout for Preflight and base styles.
- **Block elements only.** Every generated rule matches only elements with the class `builder-css` (`.flex:where(.builder-css)`). `RenderLayout` adds it to each block's `className`, so a block component needs nothing. Your own components keep the order of your site's CSS, even when a layout on the page uses the same classes. If you render layouts with your own renderer, add `builder-css` to each element that gets a block's classes (`withBuilderCssClass` from `payload-canvas/blocks`).
- **Tailwind plugins.** Pass them as a map on the server and in the canvas page. The canvas page must be a client component, because plugins are functions:

```ts
// payload.config.ts
import typography from '@tailwindcss/typography'
websiteBuilder({ css: { entry: 'src/app/(frontend)/globals.css', plugins: { '@tailwindcss/typography': typography } } })
```

```tsx
// builder-canvas/page.tsx ('use client')
import typography from '@tailwindcss/typography'
const plugins = { '@tailwindcss/typography': typography }
export default function CanvasPage() {
  return <BuilderCanvas blocks={blocks} plugins={plugins} />
}
```

- **Theme variables in the canvas.** The canvas gets the Theme global from `<ThemeStyle live />` in its layout. If you set other variables at runtime, render the same tag in the canvas layout too.
- **Standalone output** needs `outputFileTracingIncludes`. See [step 8](./install.md#standalone-output).

### Your component CSS and cascade layers

The generated CSS of a layout is in `@layer utilities`, and each rule has the specificity of one class (`.m-0:where(.builder-css)`). Where you put your own component CSS decides who wins when an editor stores a class on an element that your CSS styles too:

| Your rule is | Against a stored class on the same element (`m-0`, `p-4`) |
|---|---|
| Not in a layer | Your rule wins, whatever its specificity. Classes from the Styles panel cannot change it. |
| In `@layer components` (or `base`) | The stored class wins, whatever your specificity. A later layer always beats an earlier one. |
| In `@layer utilities` (an `@utility`, or your own rules in that layer) | The higher specificity wins. When it is equal, the page's CSS wins, because it comes after the site's CSS. |

So moving component CSS into `@layer components` changes what wins. For example, the rule `.solo .words > :first-child { margin-top: 1.5rem }` won over a heading's stored `m-0` while it was not in a layer. In `@layer components` the stored `m-0` wins, and the heading loses its space.

For each rule, ask: may an editor's class change this?

- **Yes:** put the rule in `@layer components`. It is a default, and any stored class wins. A selector inside `:where()` has no specificity, so it also loses to a class in the same layer.
- **No:** keep the rule out of layers (or in a layer you declare after `utilities`). Better: put the spacing on the container, not on the children. A `gap` or a `padding` on the component's own element does not change when an editor stores `m-0` on a child.

To let editors tune the spacing anyway, read it from a custom property that the component owns. An editor sets it with an arbitrary property class on the block, for example `[--words-gap:2rem]`:

```css
/* Not layered: the layout of the words column. Classes on the children cannot break it. */
.solo .words {
  display: flex;
  flex-direction: column;
  gap: var(--words-gap, 1.5rem);
}

/* Layered: defaults. A class an editor stores on a child wins. */
@layer components {
  .solo .words > * {
    margin: 0;
  }
}
```

Two more points:

- Tailwind sorts its rules inside one stylesheet, so `m-0 mt-auto` works on one block. It cannot sort across stylesheets: a stored `m-0` (the page's CSS) beats an `mt-auto` from your site's CSS on the same element, because the page's CSS comes later.
- The canvas loads the same CSS in the same order, so the canvas and the site agree.

### Parent hover

**State > Parent hover** in the Styles panel styles a block while the pointer is on a block around it: an arrow that moves when its card is hovered, a picture that zooms with the whole link. **Hover on** picks the block whose hover counts. The panel writes Tailwind's own classes: `group` on that block and `group-hover:` on the styled one. **Change: Smoothly** adds a short transition, for every state. Named groups (`group/card`) stay as you wrote them in the classes field.

### Classes on inner elements

A block can let the user style some of its inner elements, not only its root: a carousel's arrows, a collection list's page links, the `empty` slot of a collection list. These elements are the block's **parts**. Each part's classes live in `block.partClassName`, by part name.

There are two kinds of part:

- A slot with `styles: true`: the element that holds the slot's children, for example the `summary` and `content` of a disclosure.
- An entry of `parts`: any other element, for example the carousel's `arrow`. A part name must not be a slot name.

```ts
defineBlock({
  type: 'gallery',
  label: 'Gallery',
  fields: [],
  slots: { items: { label: 'Items', styles: true, defaultClassName: 'gap-4' } },
  parts: { caption: { label: 'Caption', defaultClassName: 'text-sm text-muted-foreground' } },
})
```

```tsx
function Gallery({ attributes, className, partAttributes, slots }: BlockComponentProps) {
  return (
    <figure {...attributes} className={className}>
      <div {...partAttributes.items} className={['grid', partAttributes.items?.className].filter(Boolean).join(' ')}>{slots.items}</div>
      <figcaption className={partAttributes.caption?.className}>A caption</figcaption>
    </figure>
  )
}
```

```json
{ "type": "collectionList", "className": "grid grid-cols-3 gap-6", "partClassName": { "empty": "col-span-full text-center", "pager": "flex gap-2" } }
```

- The component gets the classes in `partAttributes[name].className`, with the `builder-css` marker. Join them with the element's own classes.
- `defaultClassName` on a part (or on a styled slot) gives a new block those classes, like the block's `defaultClassName`. Sections get them too (`withDefaultClassNames`).
- The save hook and the canvas compile them like `className`.
- In the Styles tab, a block with parts shows a **Style target** select: **This block**, or one of its parts. The panel then edits that part's classes. A dot marks parts that have classes.
- An update merges per part: `{ "type": "update", "id": "b_list01", "partClassName": { "empty": "p-8" } }`. `null` or `""` removes a part's classes.
- `validateLayout` refuses classes on a name that is not a part. The MCP tools and the assistant list each block's `parts`.
- Built-in parts: the collection list's `empty` slot, `pager` (the page links' `<nav>`) and `pageLink`; the carousel's `slides` slot (the track), `controls`, `arrow`, `dot` and `pause`; the menu's `link`, `submenu` (a dropdown box), `submenuLink` and `panel` (the small-screen panel); the disclosure's `summary` and `content`; the popup's `trigger` and `content` slots, `panel` and `close`; the tabs' `list`, `tab`, `panels`, `panel`, `progress` and `pause`; the marquee's `children` slot; the previous / next block's `previous` and `next` slots.

### HTML attributes

Each block can carry HTML attributes in `block.attrs`. Edit them in the inspector's **Advanced** tab.

| Key | HTML | What it does |
| --- | --- | --- |
| `id` | `id` | An anchor for `#id` links, for example `contact`. Letters, digits, `-` and `_`, starting with a letter. Unique in the layout. |
| `ariaLabel` | `aria-label` | The name screen readers read, for example for a link that shows only an icon. |
| `ariaHidden` | `aria-hidden="true"` | Screen readers skip the block: decorative shapes, dots and repeated links. |
| `data` | `data-*` | Data attributes by name without `data-` (0.6.18): `{ "morph": "case-1" }` gives `data-morph="case-1"`. For the site's own scripts and link components, for example to start a shared-element transition. |
| `style` | `style="--name: value"` | CSS variables by name with the two dashes (0.6.35): `{ "--paint": "#c2410c" }`. The block's classes read them: `bg-(--paint)`. Values cannot hold `;`, `{`, `}`, `<`, `>` or line breaks. |

```json
{ "id": "b_k3x9qa", "type": "stack", "attrs": { "id": "contact", "ariaLabel": "Contact us" } }
```

- `RenderLayout` puts them in `attributes`, which every block component spreads on its root element. CSS variables come as `attributes.style`, an object, so spreading applies them. A component that sets its own `style` on that element merges them: `style={mergeStyle(attributes.style, ownStyle)}` (`mergeStyle` from `payload-canvas/react`, or `payload-canvas/blocks/client` in a client component). `BlockComponentProps.attributes` is `BlockElementAttributes`.
- The **CSS variables** field in the Advanced tab's Code group takes one `--name: value` per line.

**Bind attributes to fields** (0.6.35). In a template, a collection list item or a repeat row, an attribute can take its value from a field, like a prop. The binding key starts with `$attrs.`:

| Binding key | Sets |
| --- | --- |
| `$attrs.id` | The element's `id`. A text that is not a valid id becomes one: "Brand & Strategy" gives `brand-strategy`. |
| `$attrs.ariaLabel` | `aria-label`. |
| `$attrs.data.<name>` | A `data-*` attribute. |
| `$attrs.style.--<name>` | A CSS variable. |

```json
{
  "type": "repeat",
  "props": { "path": "stops" },
  "slots": {
    "item": [
      {
        "type": "stack",
        "className": "rounded-lg bg-(--paint) p-6",
        "bindings": { "$attrs.id": "anchor", "$attrs.ariaLabel": "name", "$attrs.style.--paint": "colour" }
      }
    ]
  }
}
```

- The value is the binding's text: paths, fallbacks, formatters and `{{ }}` templates all work.
- Each list item or repeat row gets its own values, on the site and on the canvas. A bound id stays on every row (it differs per row); keep the field unique yourself.
- A value that does not fit leaves the literal attribute: an id with no letter to start, a CSS value with `;`. A key that names no attribute (`$attrs.role`) is a `binding` problem for `validateLayout`.
- In the Advanced tab, the ARIA label and the HTML id have a bind button, and **Bound CSS variable** binds a variable by name: type `--paint`, then pick the field.
- Server-rendered blocks on the canvas get the variables on their first element too.
- An update merges per key: `{ "type": "update", "id": "b_k3x9qa", "attrs": { "ariaHidden": true, "ariaLabel": null } }`. `null` removes a key, and `attrs: null` removes all. `data` is one key: an update's `data` replaces all data attributes.
- A data attribute name holds lower-case letters, digits and `-`, and starts with a letter. Names that start with `block-`, `builder-`, `motion` or `slot` are the builder's own and are refused. The **Data attributes** field takes one `name=value` per line; a leading `data-` is dropped. A button or a link gives them to the site's link component (`linkComponent`) with its other attributes.
- Inserting a block with an id the layout already uses fails, and so does an update to such an id. A duplicate, a paste and a second copy of a section leave out the id. `validateLayout` reports a repeated id as a `constraint` problem, which blocks publishing.
- Inside a collection list item or a repeat row, only the first item keeps the `id`. The other items leave it out, so the id stays unique on the page.
- A Payload `blocks` field cannot store them, so the Advanced tab is hidden there.

## Editable classes

An editor changes a class once in the Styles panel, and every block that uses it changes, on every page, without a deploy. A class is a document of the plugin's **Classes** collection (slug `builder-classes`): a name such as `card`, Tailwind classes, and optional custom CSS. Blocks use it by name in their classes, next to Tailwind classes: `card md:col-span-2`.

It is on by default. `websiteBuilder({ classes: false })` turns it off. Options: `classes: { slug?, sheetSlug?, access?, admin?, hooks? }`. Default access: users of the admin collection (`admin.user`) and MCP keys read, create, update and delete. The site never reads the collection; it loads the compiled stylesheet.

**A class holds:**

| Field | Holds |
|---|---|
| `name` | The class name, without the dot. Letters, digits, `-` and `_`, starting with a letter or `_`. It must not be a Tailwind class (`flex`, `shadow`, `prose`), and it is unique. A code `@utility` name of your site is allowed: the class replaces that rule. |
| `label`, `group` | Shown in the Classes field's suggestions, as for code classes: "Buttons: Primary button". |
| `styles` | Tailwind classes with variants, as in a block's classes: `rounded-xl p-6 md:p-8 hover:shadow-lg`. Another class's name applies that class (`btn bg-primary`). The Styles panel edits this field. |
| `css` | Custom CSS inside the class rule, for what Tailwind cannot express: layered gradients, `&::before { … }`, `&:hover { … }`, `@keyframes`. `@import`, `@theme`, `@utility` and other rules that change the design system are refused. |
| `previousNames` | Names the class had when it was published before (read-only). Published pages that still use an old name keep their look until they are published again. |

The collection has drafts and versions, so every class has a history, and Payload's Versions screen compares and restores it.

### In the Styles panel

- **Find a class.** The **Classes** field at the top of the Styles tab shows each editable class of the block as a solid chip. A small dot on a chip means the class has unpublished changes.
- **Edit a class.** Click its chip. A banner says "Editing .card" and how far a change reaches ("Changes 12 blocks on 3 pages"). Every control now reads and writes the class's `styles`. The screen size and the state work as for a block: `md:` and `hover:` go into the class. Under the controls, **More classes in .card** holds the class's classes that no control shows, and a **Custom CSS** box edits its `css`. Click the chip again, or the banner's back button, to edit the block again.
- **New class from these styles…** In the "⋯" menu of the Styles tab's Code section. It moves the block's Tailwind classes into a new class and gives the block the class. Classes the block already had stay on it. Add the class to other blocks in their Classes field: it is suggested first, with its label.
- **Drafts.** A change shows on the canvas at once. It saves as a draft 0.6 s after the last change (one autosave version for a run of changes). **Ctrl+Z** undoes class changes in order with the other edits.
- **Publish.** The banner's **Publish class** makes the class live on every page that uses it. Publishing a page also publishes the classes it uses that have unpublished changes (as the same user), so the live page looks like the canvas. A class the user may not update stays a draft (the server logs it).
- **Rename and delete** are in the banner's **…** menu. Both dialogs say where the class is used first. **Rename** changes the class and every block that uses it, in each page's draft, through the live sessions (open editors see it at once). The old published name stays in `previousNames`, so published pages keep their look. **Delete** removes the class from every block's draft, then deletes it. Published pages lose its styles at once.
- In the Payload admin, deleting a class that blocks still use is refused with the list of pages (409). Use the Styles panel's **Delete**, which removes it from the blocks first.

### Manage classes

**Manage classes…** in the Code section's "⋯" menu opens every shared class in one list, as Webflow's style manager.

- **Search** by name, label or group.
- **Usage.** Each row shows how many blocks and pages use the class, or "Unused". A click on a used row lists the documents: pages, posts, templates, template parts, saved sections, every collection with a layout. Each link opens that document in the builder in a new tab. The counts include unsaved edits of open builder sessions.
- **Rename**, **Duplicate** and **Delete** sit on each row. Rename and Delete use the same dialogs as the Styles panel: they change every layout's draft through its live session, so an open editor keeps its unsaved edits and sees the change at once. **Duplicate** makes a draft copy named `<name>-copy`.
- **Remove unused classes** deletes every class that no layout uses. The server checks again before it deletes: the latest drafts, open builder sessions and published pages of every document, under the class's name and its former names. A class that only a published page still uses stays.
- Endpoint: `POST /api/builder/classes/remove-unused` returns `{ deleted, failed }`. Server helpers: `unusedClasses(req)` and `removeUnusedClasses(req)` from `payload-canvas`.

### Import from the site's CSS

**Import from the site's CSS** (the Code section's "⋯" menu, or `POST /api/builder/classes/import`) makes a published class from each static `@utility` rule of your CSS entry and the files it imports (not packages). The `/* @canvas Group: Label */` comment gives the label and the group. `@apply` lists become `styles`; declarations and nested rules become `css`. Names that are classes already are skipped.

After the import, the classes are the source. Delete the `@utility` rules from your CSS: until then, Tailwind may still put them in the site's CSS (when its scanner finds the name in your source files), and properties the class does not set still come from them.

### On the site

Render `ClassesStyle` in the root layout, after `ThemeStyle`:

```tsx
import { ClassesStyle, ThemeStyle } from 'payload-canvas/react/server'

<head>
  <ThemeStyle payload={payload} />
  <ClassesStyle payload={payload} />
</head>
```

- **One stylesheet for all published classes.** The classes collection's hooks compile it after every publish, unpublish and delete, with the plugin's Tailwind compile against your CSS entry, so theme tokens and plugins work. It is stored with a hash of its CSS in a hidden global (`builder-classes-sheet`). Drafts never reach it.
- **Cached by the browser.** `ClassesStyle` renders `<link rel="stylesheet" href="/api/builder/classes-sheet/<hash>.css">`, served with `Cache-Control: public, max-age=31536000, immutable`. A publish makes a new hash, and the plugin clears Next's page cache (`revalidatePath('/', 'layout')`) and the classes' cache tag. An old hash gets the current stylesheet, cached for 60 s.
- **Cache Components** (0.6.17). `ClassesStyle` reads the database inside its own `<Suspense>` boundary, like `ThemeStyle`, and takes `payload` as a `Payload` or the promise `getPayload` returns. To keep it in the static shell, render it in your own `'use cache'` component with `cacheTag(classesCacheTag(payload))` (default tag `builder-classes`, set another with `classes: { cacheTag }`). The plugin calls `revalidateTag(tag, { expire: 0 })` when the published stylesheet changes. A component that caches `ThemeStyle` and `ClassesStyle` together needs both tags:

  ```tsx
  async function SiteStyles() {
    'use cache'
    const payload = await getPayload({ config })
    cacheTag(DEFAULT_THEME_SLUG, classesCacheTag(payload))
    return (
      <>
        <ThemeTags payload={payload} />
        <ClassesTags payload={payload} />
      </>
    )
  }
  ```
- **Size.** 15 typical classes (cards, buttons, type styles, a gradient and a keyframes animation) compile to 13.9 KB, 2.4 KB gzipped, in about 50 ms. The link loads at the same time as Next's own CSS file, which also blocks the first paint, and the browser keeps it for every later page. `mode="inline"` puts the CSS in a `<style>` tag in each page instead: no extra request, but no browser cache. `origin` puts a host before the path when the site and Payload run on different hosts.
- **After a deploy** with a changed CSS entry, the first request compiles the stylesheet again.
- **The page's CSS leaves the classes out.** `compilePageCss` and the stored `<field>Css` compile no rule for a class name, with or without a variant prefix, so a code `@utility` with the same name never comes back on the page.
- `loadClassesSheet(payload)` (`payload-canvas/react/server`, read once per request) returns the stored stylesheet: `{ hash, css, names }`.

### Which rule wins

| Order on the page | Holds |
|---|---|
| 1. The site's CSS (`<link>` in the head) | Your Tailwind build, with code `@utility` rules |
| 2. The theme (`ThemeStyle`) | CSS variables |
| 3. The classes (`ClassesStyle`) | Every published class |
| 4. The page's CSS (`<style>` in the body) | The block's own Tailwind classes |

All the rules are in `@layer utilities` with the specificity of one class, so the later stylesheet wins:

- A class beats a code `@utility` rule with the same name. The class's rules never include the code rule: the compile builds each class under an internal name and renames it after the build.
- A block's own Tailwind classes beat its class: `card p-2` gets the class's look with `p-2` padding.
- Class rules are not limited to block elements (no `builder-css` marker): your own components can use the classes too.
- Use a class without a variant prefix. Put variants into the class's styles (`md:p-8`), not before its name (`md:card` styles nothing).

The canvas keeps the same order: the classes' stylesheet (compiled in the browser from the latest drafts) comes before the layout's CSS.

### MCP tools

`builderMcpTools()` adds `listClasses`, `getClass`, `upsertClass` and `deleteClass`. Each takes `collection: "builder-classes"` (the default, so agents may leave it out), and the API key needs access to the classes collection.

- `upsertClass` creates or changes a class (a draft; `publish: true` publishes it). `newName` renames it on every page, as the Styles panel does. Without `publish`, the result lists the published pages that still show the old version (`publishedPagesWithOldVersion`).
- `deleteClass` refuses a class that blocks use and lists the pages, unless `removeFromBlocks: true`. The result lists the published pages that still use the class and need publishing again.
- `listBlocks` lists the editable classes with the code classes (`siteClasses`), so agents use them in `className`.
- `builderMcpTools({ classes: false })` leaves the tools out; `classes: { slug }` matches a custom slug.

### Endpoints

| Endpoint | Use |
|---|---|
| `GET /api/builder/classes` | The classes' latest drafts, as the user may read them. The editor and the canvas use it. |
| `GET /api/builder/classes/usage` | Blocks and pages per class name (`?names=a,b` limits it). |
| `POST /api/builder/classes/rename` | `{ id, name }`: renames the class everywhere. |
| `POST /api/builder/classes/delete` | `{ id, removeFromBlocks }` |
| `POST /api/builder/classes/import` | `{ names? }`: imports code `@utility` classes. |
| `GET /api/builder/classes-sheet/<hash>.css` | The site's stylesheet. Public. |

Style edits use Payload's own REST API (`PATCH /api/builder-classes/:id?draft=true&autosave=true`), so access, hooks, validation and versions apply. The server actions are exported from `payload-canvas` for scripts: `upsertClass`, `publishClass`, `renameClass`, `deleteClass`, `importSiteClasses`, `classUsage`, `storeClassesSheet`, `loadClassesSheet`.

### Limits

- Other people's class changes reach your editor when its window gets the focus again. Canvases in your own browser follow your changes at once.
- Section thumbnails keep their picture until the section, the theme or the blocks change.
- Usage counts read every builder layout (one query per collection: latest drafts and open sessions). This is fine for hundreds of pages.
- The in-editor AI assistant's style hints list the code classes only; the MCP tools list both.
- Classes are the same in every locale.
- The new collection and global need a migration in production: run `pnpm payload migrate:create` when you prepare the release.

## Theme

The plugin adds a **Theme** global (slug `theme-settings`). Editors pick the site's colors, fonts, corner radius and spacing unit with Payload-native color, font and slider pickers. The site and the builder canvas get the theme as CSS variables. Your Tailwind `@theme` maps those variables to classes, so `bg-primary`, `font-heading` and `rounded-lg` follow the theme.

**What editors set, and the variables it writes:**

| Field | Variables |
|---|---|
| Colors: primary, secondary, accent, muted, destructive | `--primary`, `--primary-foreground`, `--secondary`, `--secondary-foreground`, `--accent`, `--accent-foreground`, `--muted`, `--muted-foreground`, `--destructive`, `--destructive-foreground` |
| Colors: background, foreground | `--background`, `--foreground`, `--card`, `--card-foreground`, `--popover`, `--popover-foreground`, `--border`, `--input` |
| Derived from the colors | `--ring`, `--chart-1` … `--chart-5`, `--sidebar`, `--sidebar-foreground`, `--sidebar-primary`, `--sidebar-primary-foreground`, `--sidebar-accent`, `--sidebar-accent-foreground`, `--sidebar-border`, `--sidebar-ring` |
| Fonts: body text, headings, code (any Google Font) | `--font-sans`, `--font-heading`, `--font-mono` |
| Corner radius (rem) | `--radius` |
| Spacing unit (px) | `--spacing` (Tailwind's spacing unit: `p-4` is 4 units) |

The names are the shadcn/ui names. Colors are stored as hex and written as `oklch(…)`. Each foreground color is dark or light, whichever reads on its color. Borders and secondary text are mixed from the background and the foreground. An empty field writes nothing, so your CSS default stays.

**1. Map the variables in your CSS entry.** Your `globals.css` stays yours. Set defaults on `:root` and map them in `@theme inline`:

```css
:root {
  --background: oklch(1 0 0);
  --foreground: oklch(0.145 0 0);
  --primary: oklch(0.205 0 0);
  --primary-foreground: oklch(0.985 0 0);
  --radius: 0.625rem;
  /* …the other colors you use */
}

@theme {
  --font-sans: ui-sans-serif, system-ui, sans-serif; /* the theme's body font replaces it */
  --font-heading: var(--font-sans);                   /* `font-heading`; the theme's heading font replaces it */
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
  /* …one --color-* line per color you use */
}
```

A shadcn/ui project already has all of this. Font aliases work too: with `--font-display: var(--font-heading, var(--font-sans))`, `font-display` uses the heading font, or the body font when the theme has no heading font.

**2. Render the theme in the `<head>`** of the site's root layout, and in the `<body>` of the canvas layout with `live` ([step 6](./install.md#the-canvas-route); React moves its tags into the head):

```tsx
// src/app/(frontend)/layout.tsx
import { ThemeStyle } from 'payload-canvas/react/server'
import config from '@payload-config'
import { getPayload } from 'payload'
import type { ReactNode } from 'react'
import './globals.css'

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* The promise, not the instance: the read stays inside ThemeStyle's <Suspense> (Cache Components). */}
        <ThemeStyle payload={getPayload({ config })} />
      </head>
      <body>{children}</body>
    </html>
  )
}
```

`ThemeStyle` writes the theme and the Google Fonts rules (`@font-face`) of the chosen families into one `<style>` tag. The server reads the rules from Google once and keeps them, so visitors never wait for a request to another site before the first paint. When Google does not answer, or for families with hundreds of files (Chinese, Japanese, Korean), the page links Google's stylesheet instead. The font files come from Google (`fonts.gstatic.com`). The tags use React's `precedence`, so React places them in the `<head>` itself and they never cause a hydration mismatch. The rule uses `:root:root { … }`, so it wins over your `:root` defaults in any load order.

For about 90 popular families (Inter, Roboto, Newsreader, Hanken Grotesk and others in `theme/fallbacks.ts`) the `<style>` tag also holds a fallback `@font-face` (`'Inter Fallback'`: Arial or Times New Roman, scaled with `size-adjust` and the ascent, descent and line-gap overrides), and `--font-sans` lists it after the family. The text then keeps its size and line height when the web font loads, so the swap moves nothing (on the demo home page, CLS fell from 0.0007 to 0.00004). Other families keep the plain `sans-serif` or `serif` fallback.

| Prop | Default | What it does |
|---|---|---|
| `payload` | required | The Payload instance, or the promise from `getPayload({ config })`. Pass the promise under Cache Components: the connection is then made inside `ThemeStyle`'s `<Suspense>` boundary. |
| `fonts` | `true` | `false` leaves the Google Fonts rules and links out (for self-hosted fonts). |
| `live` | `false` | Reloads the theme in the browser when the global is saved in another tab, or when the page becomes visible again. Use it in the canvas layout. |

Other frontends: `loadTheme(payload)` from `payload-canvas/react/server` returns `{ data, css, fontsHref }`. `themeOutput(doc)` from `payload-canvas/theme` turns any theme document into the same output. `GET /api/builder/theme` returns it over HTTP.

**Caching.** `ThemeStyle` reads the global once per request, never from Next's data cache. The read sits in its own `<Suspense>` boundary, so it works with Next's Cache Components; see [Cache Components](./rendering.md#cache-components) to keep the theme in the static shell. After each save the plugin calls `revalidateTag(<cacheTag>, { expire: 0 })` and `revalidatePath('/', 'layout')`, so statically rendered pages render again with the new theme. Tag your own cached theme reads with the cache tag. Saves with `context: { disableRevalidate: true }` (seed scripts) skip this.

**Styles panel.** The color swatches read the canvas, so they show the theme's colors. The Font list shows the theme's families ("Inter", not `var(--font-sans)`).

### Colour schemes

A colour scheme is a second set of the theme's colours, for example a dark one. Add it in the Theme global under **Colour schemes**: give it a name and save. With no colours of its own it gets the opposite of the theme's colours (a dark version of a light theme), which you can then change. Up to 8 schemes.

In the builder, select a section and pick the scheme under **Styles > Background > Scheme**. Its background, its text and every theme colour inside it follow (`bg-card`, `text-muted-foreground`, `border-border`, a button's `bg-primary`), so no block needs new classes. In a dark scheme the design variables use their dark value.

The block gets the attribute `data-scheme="dark"` (`attrs: { data: { scheme: 'dark' } }` in a layout), and the theme's CSS sets the variables on it. Your own components can use the attribute too. Your app's CSS must read the variables where they are used, as shadcn/ui sets it up: `@theme inline { --color-primary: var(--primary) }`. With a plain `@theme` block, colours are fixed on `:root` and do not follow.

The schemes are fields of the Theme global (`schemes`), so a production site needs a migration (`payload migrate:create`).

### Design variables

Named colors, sizes and fonts that blocks and classes use by name, as Webflow's variables. Change a variable once in **Theme > Variables**, and every page that uses it changes.

| Type | Value | Classes | CSS variable |
|---|---|---|---|
| Color | a hex color or any CSS color | `bg-brand`, `text-brand/80`, `border-brand`, `from-brand` … | `--color-brand` |
| Size | a CSS length: `24px`, `1.5rem`, `clamp(1rem, 4vw, 3rem)` | `p-gutter`, `mt-gutter`, `gap-gutter`, `w-gutter`, `-mx-gutter` … | `--spacing-gutter` |
| Font | a Google Fonts family (the site loads it) | `font-display` | `--font-display` |

- **Names**: lower-case letters, digits and single dashes, unique across all types. Names the theme already uses (`primary`, `background`, `sans`, `full`, palette shades like `red-500`) are refused.
- **Dark mode.** Colors and sizes can have a **Dark mode** value. By default the variables follow the `.dark` class (Tailwind's class strategy): the dark value applies on an element with `dark` and everything inside it. `ThemeStyle` writes `:root:root.dark, :root:root .dark { --color-brand: … }`. With the `@custom-variant dark (&:is(.dark *))` of the starter, `dark:` classes and the variables switch together.
- **Your own dark selector.** A site that marks dark mode some other way sets `theme: { darkSelector: '[data-tone=dark]' }`, or a list such as `['[data-tone=dark]', '.tone-dark']` (0.6.22). Then the site needs no extra `dark` class for the variables. `ThemeStyle`, the canvas and `GET /api/builder/theme` all write the rule under these selectors: `:root:root[data-tone=dark], :root:root [data-tone=dark] { … }`. A selector that cannot follow `:root:root` directly, such as `html.night`, goes inside `:is()`. The app stops at startup when a value is not a selector. Keep your `@custom-variant dark` in step with it, so `dark:` classes switch at the same time.
- **How it works.** `ThemeStyle` writes the values as CSS variables. Both Tailwind compiles (the save hook and the canvas) add a `@theme inline reference { --color-brand: var(--color-brand); … }` block after your CSS entry, so the classes exist and read the variable. The compiled CSS holds no values: a new value changes every page at once, without a new compile. Adding, renaming or deleting a variable changes which classes exist; the next save or render compiles again (the stored page CSS and the classes stylesheet carry a hash of the names).
- **Classes.** Variables work in editable classes too: `bg-brand p-gutter` in a class's styles, `var(--color-brand)` in its custom CSS.
- **Styles panel.** The color picker lists the color variables first, under **Variables**, with a swatch. The spacing, size and font suggestions list their variables first. After a theme save, open editors and canvases load the variables again.
- **Renaming or deleting a variable in use** shows a warning in the theme form before you save: which blocks and classes still use the old name, with links to the pages. The old classes stop working after the save.
- **AI and MCP.** The assistant's system prompt and the MCP `listBlocks` tool list the variables with their values and example classes. `GET /api/builder/style-tokens` returns them as `variables`. `GET /api/builder/theme/variables/usage` returns where each variable is used.
- Helpers in `payload-canvas/theme`: `variableTokens`, `variablesThemeCss`, `variableNameProblem`, `variableValueProblem`, `textUsesVariable`.

**Options:**

```ts
websiteBuilder({
  // …
  theme: {
    slug: 'theme-settings',        // default
    label: 'Theme',                // default
    access: { update: isAdmin },   // default: anyone reads, admin users and MCP keys update
    admin: { group: 'Settings' },  // merged into the global's admin config (group, livePreview, …)
    hooks: { afterChange: [log] }, // run after the plugin's own hooks
    cacheTag: 'theme-settings',    // default: the slug
    darkSelector: '.dark',         // default; a selector or a list, where the dark values apply
  },
})
```

`theme: false` leaves out the global, the endpoint and the theme fonts in the Styles panel. The plugin throws an error if a global with the same slug exists already.

**The pickers on other fields.** They work on any text field (the slider also on number fields):

```ts
{ name: 'brandColor', type: 'text', admin: { components: { Field: 'payload-canvas/theme-client#ThemeColorField' } } }
{ name: 'titleFont', type: 'text', admin: { components: { Field: 'payload-canvas/theme-client#ThemeFontField' } } }
{ name: 'gap', type: 'number', admin: { components: { Field: 'payload-canvas/theme-client#ThemeSliderField' }, custom: { min: 0, max: 64, step: 4, unit: 'px' } } }
```
