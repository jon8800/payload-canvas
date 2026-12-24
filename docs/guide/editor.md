# The editor

## The builder view

The builder is a full-screen admin view at `/admin/builder/<collection>/<id>`. It has no Payload nav and no document header: one top bar holds everything.

How editors open it:

- the document's **Builder** tab (a link to the view),
- the **Open builder** button on the layout field in the normal Edit view (a new document must be saved first). The field also shows "3 sections · 24 blocks" and the list of sections,
- the old tab URL `/admin/collections/<collection>/<id>/builder`, which redirects to the view,
- with `editor.openInBuilder: true`, a click on a saved document in the collection list.

**Open documents in the builder.** `websiteBuilder({ editor: { openInBuilder: true } })` (default `false`) makes the builder the document's main view. Opening a saved document goes straight to `/admin/builder/<collection>/<id>`. Payload's form stays for new documents until their first save, in drawers, for users who cannot save, for documents in the trash, and with `?form=1` in the URL. The builder's **All fields** menu item opens the form with `?form=1`. The form then stays for that document until a full page load, or until you open the builder for it again. The builder's back arrow goes to the collection list. A collection that sets its own `admin.components.views.edit.default` keeps it. The option registers `payload-canvas/client#DocumentEditView`, so run `pnpm payload generate:importmap` after you turn it on.

The top bar, left to right:

- **Back** to the document's Edit view (to the collection list with `openInBuilder`), the admin icon (to the dashboard), and `Collection › Title`. Click the title to rename the document: Enter or leaving the field saves it (as a draft when the collection has drafts). Escape cancels.
- The status: **Draft** (never published), **Published**, or **Changed** (published, with newer draft changes). Hover it for the last change, the creation date, the last publish and the number of versions (opens the Versions drawer).
- Undo and redo, the canvas width and the active breakpoint. **Fluid** (the default) fills the space between the sidebars, so the breakpoint follows the free width. Desktop (1280 px), tablet, mobile and a custom width are fixed widths. In a template: the sample document the canvas previews.
- The people on the page, and the save state: **Saving…** while changes are on their way, then **Saved · 12:04**.
- **Preview** opens the draft preview (the collection's `admin.livePreview.url`, else `admin.preview`), or the public page (the plugin's `url` option), in a new tab.
- **Page settings** opens the document's own edit form in a Payload drawer: title, slug, SEO, and for a template its collection and sample document. The top bar updates after each save.
- The AI assistant (with the `ai` option), the keyboard shortcuts, and **Publish changes**. Its menu has **Unpublish**, **Revert to published** (drops all draft changes, after a confirmation), **Versions** and **API** (Payload's own screens, in a drawer over the builder), **All fields** (Payload's edit form) and a link to the live page. In the Versions drawer, open a version to compare it, then **Restore as draft**: every open editor gets the restored layout, and the site keeps the published version until you publish.

The left sidebar has three tabs: **Layers** (the block tree), **Blocks** and **Sections** (only when there are sections to insert or a place to save them). Each fills the sidebar. Alt+1, Alt+2 and Alt+3 (⌥1, ⌥2, ⌥3 on a Mac) open them, and the browser keeps the last tab. As in Webflow, adding a block or section from **Blocks** or **Sections** opens **Layers**: a click shows the new block there, selected; a drag opens Layers when it starts, so you can drop on the canvas or anywhere in the tree (an empty tree too).

**Layers** has a search field (0.6.17). It shows the blocks whose name, type, text or item name ("Slide 2") holds every word you type, with the blocks around them opened. Escape clears it. **Collapse to top sections** closes everything inside the page's sections, so a long page fits on one screen. When the layout has one root block with children (a page wrapper), its children are the sections and the wrapper stays open. On large pages (about 250 blocks) the canvas sends one pointer move per animation frame, and the editor looks up block rects in a map built once per measurement.

The sidebars resize: drag the edge, or focus it with Tab and use the arrow keys (Shift for larger steps). A double-click or Enter resets the default size. The sizes are kept in the browser.

While the canvas loads, the frame shows **Loading canvas** with a short moving line (0.6.27). It shows only when the load takes longer than a quarter of a second. The iframe stays invisible until the canvas shows the layout, so an empty page never flashes. The frame takes the colors of the canvas page from its last load: the canvas sends its page's background, text color and `color-scheme` when it first shows the layout, and the browser keeps them for that canvas route. Before the first load, the frame uses the admin's colors, never a fixed white. A canvas that has not shown the layout after 20 seconds shows anyway, so an error in it is visible.

The canvas frame resizes too. Drag the handle on its left or right edge: the frame stays centered and shows its width and breakpoint while you drag. Hold Shift to snap to the breakpoint and device widths. The new width is a custom width. Double-click a handle (or press Enter on it) to go back to the device you started from, or to fluid. The stage scrolls sideways only when the frame is wider than the stage, for example a fixed width at 100 % zoom.

Publishing. All editors of a document share one live session (see [Multiplayer editing](./multiplayer.md#multiplayer-editing)). The session saves the layout as a draft about a second after each change. **Publish changes** saves what is still unsaved, then publishes with Payload's Local API as the signed-in user, so access control, hooks and versions work as usual. **Unpublish** sets the document back to draft. **Revert to published** loads the published version into the session, so every open editor reloads the canvas, and saves it again. Every open editor sees the new status at once.

Save rules. Every save checks the layout. A broken layout (wrong shape, duplicate ids, unknown block types, wrong prop types) blocks every save. Unfinished blocks do not block drafts, autosave or live sessions: a missing required prop, a prop whose value does not match its `builderFormat` (for example a half-typed video URL), a value outside the field's limits (`minLength`, `maxLength`, `min`, `max`, `minRows`, `maxRows`, an email address without a valid form), a message from the field's own `validate` function, a block in a slot that refuses it, and a binding the prop cannot use. All of these can be true while someone is still typing. They block **Publish** only, and the problem list names the block ("Video: this YouTube link does not point to a video", "Product: SKU: use a SKU like ABC-123"). Click a problem to select the block. See [Validation, hooks and access on block fields](./custom-blocks.md#validation-hooks-and-access-on-block-fields).

Adding blocks on the canvas. Hover the canvas: a small **+** shows on the edge between two blocks next to the pointer (above or below in a column, left or right in a row), and in the middle of an empty container. Click it to open a picker with the blocks and sections that fit there (slot rules apply). Type to search, use the arrow keys and Enter, or click. The new block goes in exactly that place and is selected. The **+** hides while you drag and while you edit text on the canvas. It does not show next to a small block (under 48 px along the list and under 160 px across, at 100 % zoom), and it never covers more than a fifth of a block: the parent gets the **+** instead. It also hides over the controls of interactive blocks (a carousel's arrows, a tab).

Interactive blocks on the canvas. Select a block inside a closed accordion item, a hidden tab, another slide or a closed popup, on the canvas or in Layers: the canvas opens the item, the tab or the popup, or moves to the slide, and scrolls the block into view. Arrows, dots, tab buttons and popup triggers work as on the site: a click on them selects nothing. Outlines of blocks inside a container that hides its overflow (a carousel's viewport) are cut at the container's edge.

Drag and drop. Drag a block by its row in the outline, by the grip on the selected block's bar, or from the **Blocks** and **Sections** tabs. Slot rules apply: a slot that refuses the block is never a target. Escape cancels the drag. One drop is one undo step, and collaborators see the move at once. There are two styles:

- **Drop line** (`'indicator'`, the default). A line or a box shows where the block lands. Blocks move when you drop.
- **Smooth** (`'smooth'`). The block lifts and follows the pointer. The other blocks and the outline rows slide out of the way, so a gap shows where the block lands. In a grid, blocks move into the next cell. On drop, the block slides into the gap. On cancel, it slides back.

Set the default with `websiteBuilder({ editor: { dragMode: 'smooth' } })`. Each user can change it with the grip button in the canvas status bar, next to the zoom. The choice stays in that browser. When the system asks for less motion (`prefers-reduced-motion: reduce`), the editor always uses the drop line. Both styles use the same drop rules, so the same drop gives the same result. Smooth mode moves blocks with CSS transforms only and never changes the layout before the drop.

Drop outlines. While you drag, a thin dashed line marks every container on the canvas that takes the block, by the same slot rules. The container the block would drop into gets a stronger line, and its name when a drop line shows. The lines are drawn over the canvas, so the page never moves. Turn them off in the same grip menu (**Outline where blocks can drop**), or set the default with `websiteBuilder({ editor: { dropOutlines: false } })`.

Access. The view sends signed-out visitors to the login page and back. Users without admin access go to Payload's "unauthorized" page. A document that does not exist, or a collection without the builder, shows "not found". A user who can read but not update the document gets the normal Edit view.

### Content mode for clients

Content mode lets a site owner's client change text, images and links without breaking the design. Webflow's Editor and Elementor's role manager work the same way.

```ts
websiteBuilder({
  editor: {
    // Users with the "editor" role get content mode. Everyone else keeps full rights.
    canEditDesign: ({ user }) => user?.role !== 'editor',
  },
})
```

The default is `true` for everyone, so nothing changes until you set it. A function that throws counts as `false`. The starter adds a **Role** field (Admin or Editor) to its users and uses it here.

In content mode, editors can:

- change text, textarea, rich text, upload (image and video), email and link props in the inspector,
- edit text on the canvas,
- in a block marked **Editors can add, remove and reorder its items**: duplicate, delete and reorder its direct children (FAQ items, team cards). They cannot restyle them.

They cannot add, move, duplicate or delete other blocks, and they see no Blocks or Sections tab, no **+** buttons, no drag and drop, no Styles, Motion or Advanced tab, no classes, section variants, visibility conditions, bindings or page regions. Design props (selects, checkboxes, numbers, relationships, heading levels) are hidden too. The top bar shows **Content mode**.

Users with design rights get **Edit as client** (the person with a pencil) in the top bar. It shows the editor as clients see it. Turn it off to edit the design again.

Which props are content. The field type decides: `text`, `textarea`, `richText`, `upload`, `email` and link groups (`linkField()`) are content. A group, row or array is content when every field inside it is. Everything else is design. Override it per field with `admin.custom.builderContent`:

```ts
{ name: 'anchor', type: 'text', admin: { custom: { builderContent: false } } }, // a setting, not text
{ name: 'badge', type: 'select', options: ['New', 'Sale'], admin: { custom: { builderContent: true } } },
```

Mark a list. Select the block that holds the items, open the **Advanced** tab and turn on **Editors can add, remove and reorder its items**. It is stored as `editableItems: true` on the block. A new item must be a copy of an item already there.

The server enforces it. Every write checks the change against the layout before it: the live editor's commits, the operations endpoint, the MCP tools, the AI assistant, editable class renames, and saves through REST, GraphQL or the Edit view. A design change from a user in content mode is refused with a 403 and a message such as `In content mode you can change only text, images and links. "Hero" cannot be moved.` The editable classes collection and the theme global are design too: content mode cannot create, update or delete them. Payload's **Restore** of a version is checked the same way: a version with another design is refused with `This version has a different design, so only a designer can restore it.`, and a version that differs only in content restores. (Payload's Restore button shows its own generic error; the API response carries the message.) Publishing, unpublishing and **Revert to published** stay allowed: they never bring back a design that is not already published.

### Several blocks at once

Hold Shift (or Ctrl / ⌘) and click to add a block to the selection, on the canvas or in Layers. A click on the text of another card adds that card. In Layers, Shift selects a range, and Shift with the arrow keys grows it. Ctrl/⌘+A selects every block at the same level.

- The inspector shows what is selected and the actions on all of it: **Group** (a new Stack around the blocks, Ctrl/⌘+G), **Duplicate**, **Copy**, **Hide** and **Delete**. Each is one undo step.
- A style you set in the inspector goes to every selected block. The other classes of each block stay.
- Drag one of the blocks and all of them move, in their order. Alt+Up and Alt+Down move them one place.
- Ctrl/⌘+Shift+G removes a Stack and keeps the blocks in it.

### Page checks

The checklist button in the top bar looks at the page as a visitor sees it, on a laptop and on a phone, and lists what is wrong. Most problems have a button that fixes them, and **Fix all** fixes them together, as one undo step.

| Checks | What the fix does |
| --- | --- |
| Text with too little contrast | Uses the closest theme colour that is readable, or a stronger shade of the same colour |
| No main heading, two of them, or a skipped level | Changes the heading levels. The look stays |
| Pictures without a description | Writes one (the AI assistant looks at the picture), or you type it, or mark it as decoration |
| Links and buttons without a name | Writes a name for screen readers |
| Buttons without a link, links to pages that do not exist, `#links` without a target | Links to the page the words mean ("Contact us" goes to Contact), or gives the section its name |
| A page wider than a phone | One column, wrapped rows or a maximum width on phones. Each fix was tried on a copy of the page first |
| Very small text and links that are hard to tap on phones | Makes them larger |
| No title, description or picture for search and sharing | Writes them from the page. Needs a `meta` group with `title`, `description` and `image`, as the SEO plugin adds |
| The main picture loads late | Loads it first |

**Publish** runs the checks too. Without problems it publishes at once. With problems, the list opens and offers **Fix all and publish** or **Publish anyway**. Tips never hold up a publish. The small cross on a row ignores that check on this page, in this browser. `editor.checkBeforePublish: false` turns the check on Publish off.

Texts are written by your AI adapter (`ai` in the plugin options). For a picture, the browser sends a small copy of it, at most 512 px. Without an adapter you type the texts yourself, and everything else still works.

## Inline editing

Text and images edit in place on the canvas, in every block: the default blocks, your own components, and existing Payload components adopted with `fromPayloadComponents`. You do not need to change your components.

### Text

- Hover text that can be edited: the cursor turns into a text cursor and a faint dashed outline shows.
- Double-click the text, or select the block and press Enter. Type. Escape ends editing. In a one-line text field, Enter ends it too. In a textarea, Enter adds a line break and Ctrl+Enter ends editing.
- Rich text opens a small Lexical editor with a toolbar (paragraph and heading types, lists, bold, italic, links). Ctrl+K adds a link.
- One editing session is one undo step. Collaborators see the typing live.
- A prop bound to document data, and a prop the user may not change (field `access`), stay closed: the editor says why.

**How the canvas finds the text.** After a block renders, the canvas compares the block's props with the text of its elements:

- It looks at text, textarea and richText fields, also inside groups, array rows (`headingLines.0.text`, `cards.2.heading`) and `hasMany` text fields (`tags.1`). A field with no value counts as its `defaultValue`, as your component renders it.
- An element matches a prop when its text equals the prop's value. Runs of whitespace count as one space. Rich text matches without any whitespace, because paragraphs have no separator in the DOM.
- The smallest element with that text wins. A value split across elements (an accent word in a `<span>`) maps to the element around both parts. Icons and empty decoration inside the element stay out of the editing.
- Rich text maps to its container (the `<div>` around the paragraphs), never to one paragraph, so the editor can add paragraphs.
- The canvas does not guess. Nothing is marked when one value shows in two visible elements, when two props have the same text, or when one element matches two props.
- Blocks rendered on the server ([Server components in the canvas](./server-blocks.md#server-components-in-the-canvas)) map the same way. When editing ends, the value is saved and the server renders the block again.

**Limits.** The text on screen must equal the prop. These cases stay in the inspector:

- Text your component changes in JavaScript: `.toUpperCase()`, truncation, a heading split into words, markup such as `*accent*` that becomes a `<span>`. (CSS `text-transform: uppercase` is fine: the DOM text is unchanged.)
- A prop shown inside a sentence with other text in the same element (`<p>Call us on {phone}</p>`).
- The same text twice on the block (a marquee that repeats its items).

**Mark the element yourself** when the automatic mapping cannot find it. `editableText(mode, path)` returns the attribute in the canvas and nothing on the site. A mark always wins over the automatic mapping.

```tsx
import { editableText, type PayloadBlockProps } from 'payload-canvas/react'

export function Hero({ heading, builder }: PayloadBlockProps<HeroBlock>) {
  // The site shows "*Your* day" with an accent span. The mark tells the canvas which prop it is.
  return <h1 {...editableText(builder.mode, 'heading')}>{heading}</h1>
}
```

Put the mark on the element that holds the text and nothing else.

### Images

Every image that shows an upload prop can be replaced on the canvas:

- Hover the image: a **Replace** chip shows inside its top right corner (above a small image, and lower down when the selected block's action bar sits in that corner). It uses the part of the image that shows, so an image cut off by a carousel or a card gets the chip on its visible part. Text over an image (a hero heading) wins: hover a free part of the image.
- Double-click the image, or click the chip, to open the media popover:
  - **Choose from library**: Payload's list drawer for the field's upload collection.
  - **Upload a file**: a file picker. The file goes to the upload collection with its name as alt text.
  - **Generate image**: the AI image action. Shown when `ai.images` is set up. See [Image generation](./ai.md#image-generation).
  - **Remove**: empties the field. Not shown for required fields.
  - **Alt text**: saved in the block's own alt prop when it has one next to the upload (`alt`, `altText`, `<field>Alt`). Otherwise it is saved on the media document, so it changes everywhere that file is used.
- Drag an image file from your computer onto an image on the canvas to upload it and replace the image.
- When several uploads lie under the pointer (a video and its poster, a background under a photo), the popover has a list to pick one.
- Every replace is one undo step, and collaborators see it at once. Alt text saved on the media document is not part of the undo history.

**How the canvas finds the images.** It reads the URLs of `<img>` (also `srcset` and `<picture>` sources), `<video>` (the file and the poster), inline `background-image` styles and, for uploads still not found, CSS backgrounds from classes. It compares them with every URL of the block's media documents: the file, the thumbnail and each image size. `next/image` URLs (`/_next/image?url=…`) count as the image they wrap. Uploads in array rows (`photos.3.image`) and `hasMany` uploads (`gallery.2`) work too.

**Limits.** An image whose URL is not one of the block's uploads cannot be replaced on the canvas (an image from page data, a fixed file in `/public`). An empty upload field has no URL to match: mark its placeholder. Images inside rich text are edited in the inspector.

**Mark the element yourself** with `editableImage(mode, path)`. The default Image block marks its image and its empty placeholder this way:

```tsx
import { editableImage } from 'payload-canvas/react'

{photo ? <img {...editableImage(builder.mode, 'photo')} src={photo.url} alt="" /> : <div {...editableImage(builder.mode, 'photo')}>Add a photo</div>}
```
