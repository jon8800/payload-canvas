# Changelog

All notable changes to `payload-canvas` and `create-payload-canvas`. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The packages use [semantic versioning](https://semver.org/). Before 1.0, a minor version can break the API.

## [Unreleased]

## [0.8.0] - 2026-12-24

The big one: several blocks at once, page checks that fix what they find, A/B tests, form integrations, popups that open by themselves, colour schemes, and lighter pages. (0.7.0 was never released. Its changes are here.)

**Upgrading from 0.6:** make a migration (`payload migrate:create`). New: the theme's `schemes`, the forms' `integrations`, the global `builder-form-integrations`, and the collections `builder-live-leases`, `builder-ab-tests`, `builder-ab-counts`, `builder-form-deliveries` and `builder-form-delivery-attempts`. Leave a feature out and its tables go too: `abTests: false`, `forms: { integrations: false }`. Run `generate:importmap` and `generate:types`. A layout with its own `ThemeStyle` and `ClassesStyle` (without `BuilderHead`) adds `<AbTestScript>` to use A/B tests. Three defaults changed. Users of a login other than the admin's can no longer change the theme, classes and saved sections (see Security). `defaultBlocks()` holds every built-in block, so editors see new ones: `defaultBlocks({ builtins: false })` keeps the old list. And check your page route for unpublished pages (see Security), or run `npx payload-canvas doctor`, which finds it.

### Security

- **Shared design is for admin users only.** By default, any signed-in user could change the theme, the editable classes (with custom CSS) and saved sections, also users of another login such as `customers`. Now the default is users of the admin collection (`admin.user`) and MCP keys. A site that gives another collection these rights sets `access` in the `theme`, `classes` or `savedSections` option.
- **The page route in the install guide served pages that were never published.** Payload's Local API skips access rules, so a route needs its own filter. **Check your page route:** without `draft`, it must ask for `_status: { equals: 'published' }`, or read with `overrideAccess: false`.
- An assistant reply that failed its tool schema (`schema_enforcement_failed`) runs none of its tool calls.

### Changed

- **Public pages load less JavaScript.** In the starter, the part a page adds on top of Next.js and React is a third smaller with animations (183 to 169 KB in total, 142 KB of it Next.js and React), and the contact form page went from 298 to 250 KB. The motion runtime no longer brings checks and labels, and `payload-canvas/forms/react` has every helper a form renderer needs (`formPicks`, `isLabelShown`, `acceptPatterns`, `formRichText`, …), so a renderer never imports `payload-canvas/forms` in the browser.
- **Theme fonts no longer hold back the first paint.** The page holds Google's font rules itself instead of linking a stylesheet on another site: text shows 0.6 to 0.7 seconds sooner on a slow phone. The starter no longer preloads Geist, which every visitor downloaded (68 KB) even when the theme had another font.
- **AI agents read far less.** `getBlockSchema` (MCP and the assistant) names the child blocks of a container instead of sending all their schemas: a Form block went from 406 to 19 KB. `listBlocks` now holds the theme's colours and fonts.
- **Publish checks the page first** and offers to fix problems. `editor.checkBeforePublish: false` turns it off.
- **Two servers never edit the same document at once.** The server that opens a page takes a lease on it; another one says so and takes over within 30 seconds after it stops. Rolling deploys are safe.
- The admin styles are plain CSS. The package ships no `.scss` files.
- **Every built-in block is there by default.** `defaultBlocks()` holds tabs, carousel, accordion, popup, marquee and the others, and `defaultComponents` has their components. `embed` needs its option: `defaultBlocks({ embed })`. `icon` takes an SVG from the media library, and your icon set with `defaultBlocks({ icons })`. A block of the site with the same type wins, and a list with both `defaultBlocks()` and `builtinBlocks()` still works.
- **One block list.** The site, the canvas and the MCP tools read the plugin's list, so `blocks` is optional for `loadLayoutData` and `BuilderCanvas`. `builderMcpTools()` takes the same options object as `websiteBuilder()`.
- A saved section's card says what a click does: "Each page gets its own copy" or "Stays in sync on every page".
- The docs moved from one long README to [docs/guide](docs/guide), one page per topic.
- **Much smaller pages.** A linked document loads without its layout, generated CSS and references. Before, a menu carried the whole layout and stylesheet of every page it linked to. A block with a relationship field to a builder collection still gets the layout. The hidden references field is never populated (`maxDepth: 0`).
- **A faster editor on long pages.** Scrolling and hovering no longer restyle the whole admin, scrolling the canvas no longer measures every block per frame, an edit measures the page once instead of twice, and typing does not wait for Layers.
- **Other admin pages no longer download the editor** (about 185 KB of compressed JavaScript less on each).
- **Easier first steps.** Headings, text, images and buttons open on Content until you pick a tab. A page of 40 blocks or more opens with its sections closed in Layers the first time. A document that was never published shows "Publish" instead of "Publish changes". The heading's "Tag" is now "Heading level".
- `RenderLayout` logs a warning once for each block type it has no component for. Before, the block went missing without a message.
- `create-payload-canvas` downloads the starter of its own release instead of `main`, and needs Node.js 22.13 or later.
- Tested with Payload 3.97, Next.js 16.5, React 19.3.1, Motion 15, Zod 4 and `@anthropic-ai/sdk` 1.25.

### Added

- **Select several blocks.** Shift, Ctrl or ⌘ and a click on the canvas or in Layers; Shift+Up and Shift+Down in Layers; Ctrl/⌘+A for a whole level. Move, duplicate, copy, hide, delete and style them together, each as one undo step. **Group** (Ctrl/⌘+G) puts them in a Stack, Ctrl/⌘+Shift+G takes one away. The assistant knows the whole selection.
- **Page checks with one-click fixes.** The checklist button in the top bar looks at the page on a laptop and a phone: contrast, headings, pictures without a description, links that go nowhere, a page wider than a phone, small text, search title and description, the main picture's loading. **Fix all** is one undo step. The AI adapter writes missing texts, and looks at the picture for its description. See the [editor guide](docs/guide/editor.md#page-checks).
- **A/B tests.** "Test another version" in a block's menu. Up to four versions, a split, five goals, and results in plain words. Pages stay static. On by default. See [A/B tests](docs/guide/ab-testing.md). For sites: `trackGoal`, `setAbTestConsent`, `AbTestScript`, `AB_TEST_SCRIPT_HASHES`, and the `lazy` prop for block components.
- **Form integrations.** Forms send each answer to Slack, Discord, Mailchimp, Brevo, HubSpot or a webhook (Zapier, Make, n8n). Fields are matched for you, "Send a test" shows the service's real answer, failed sends are tried again for about 8 hours, and a submission shows where it went, with "Send again". Keys are stored encrypted in the new global "Form integrations", or come from code. `FormIntegration` adds a service of your own. See [Integrations](docs/guide/forms.md#integrations).
- **Popups that open by themselves**: after some time, after scrolling, or when the visitor is about to leave, with how often and on which pages.
- **Colour schemes.** The Theme global holds other sets of your colours (a new one starts as the dark version of your theme), and a section picks one under Styles > Background. Everything inside follows.
- **Parent hover** in the Styles panel (`group-hover:`), and **Change: Smoothly** for every state.
- **Move a page from any platform with AI.** The MCP tool `getTransferGuide` and `npx payload-canvas skill` teach an agent to rebuild a page from Webflow, Framer, WordPress or a screenshot with your blocks. SVG logos, drawings and icons come over exactly, with the new tool `uploadSvg`.
- **Your own icons.** The icon block takes an SVG file from the media library and draws it in the text colour, so size, colour and hover effects work.
- MCP and assistant tools for A/B tests (`createAbTest`, `getAbTestResults`, `pickAbTestWinner`) and form integrations (`listIntegrationChoices`).
- `updateEach()` (`payload-canvas/live`): the bulk update for builder collections.
- `{ all: [...] }` in `builderCondition`.
- **`npx payload-canvas init`** adds the builder to an existing Payload app: the packages, the plugin, the canvas route, the theme in the site's layout and a page route. It never replaces a file, and prints what it cannot do. `--dry-run` shows the changes first. With `--forms` (it asks), it also sets up forms on pages with Payload's own form plugin.
- **`npx payload-canvas doctor`** finds setup mistakes that give no error: missing shared classes or theme, a page route that shows drafts, a missing canvas route, an old import map, standalone output without the CSS files, two copies of Payload or React.
- **`loadPage`, `BuilderPage` and `BuilderHead`** (`payload-canvas/react/server`): a page route in three lines. They follow access and publishing, resolve links by the `url` option, and serve the page's CSS as a cached file.
- **`staticPages`**: clears the site's static pages when content they show is published, unpublished or deleted, also from a scheduled publish. Drafts clear nothing.
- `BuilderStyle` takes `cssHref`, so a page with several layouts can use `pageCssLink`.
- `cssFieldName` moved to the core; the export from the package root stays.

### Fixed

- A key removed from a JSON field in a settings panel came back after saving.
- The editor's live connection waits longer between tries when the server refuses it, and shows why.
- A missing saved section shows "Saved section not found" on the canvas. Before, it said "Component".
- The block name on the canvas no longer cuts off the bottom of letters such as "g".

## [0.6.39] - 2026-12-15

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.39`.

### Added

- **Load more comes in smoothly.** A press of a "Load more" button (`paginate: "more"`) no longer drops the next batch in at once. By the new `moreReveal` prop (**New items come in**): `rise` (default) fades each new item in and lifts it 1rem, staggered 40 ms in reading order (capped at eight steps; items below the screen do not hold up the rest), while the list's bottom edge sweeps down to its new height and the button rides it from where it was; `fade` does the same without the lift; `none` keeps the instant reveal. Reduced motion is always instant. The motion runs on the Web Animations API on top of the item's own styles (the lift adds to its `translate`), and reads the CSS variables `--more-duration`, `--more-stagger`, `--more-distance` and `--more-ease` from the list. Entering items carry `data-entering` and `--more-index`. Exports `moreRevealOf`, `revealTiming`, `MORE_ENTERING_ATTRIBUTE` and the `MoreReveal` type.

### Fixed

- **The page no longer follows the Load more button down.** The button box has `overflow-anchor: none`, so scroll anchoring cannot pick it and scroll the page as the list grows. When the first new item is wholly below the screen, the page scrolls it into view (smoothly, or at once under reduced motion).

## [0.6.38] - 2026-12-15

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.38`.

### Added

- **Load more on collection lists:** `paginate: "more"` shows the first `limit` items and a "Load more" button that shows `limit` more in place, without a page load. Every match (up to `MAX_MORE_ITEMS`, 200) is in the page and the rest is hidden, so search engines read every item and a press needs no request. Focus moves to the first new item, a polite status line reads `moreStatus` (`{count}`, `{shown}`, `{total}`), and the address takes the new page (`?page=N`, or the page in the path with `pagePath`), so a reload keeps the items. Without JavaScript the button is a link to one batch more, which the server renders. Props `moreLabel` and `moreStatus` (localized), part `loadMore` (the box is the `pager` part). `ListPages.more` (`ListMore`) carries the counts and the addresses for components that place items themselves; `pageHref`, `listTotalPages` and `withMore` are exported.

## [0.6.37] - 2026-12-10

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.37`.

### Added

- **The page CSS as a cached file: `pageCssLink`** (`payload-canvas/react/server`). A `<style>` tag sends its CSS twice: once in the HTML and again in the React Server Components payload that Next.js puts in the same HTML. On a real site that was about 100 KB of CSS sent twice on every page. `pageCssLink(payload, css)` stores the CSS in Payload's key-value store (`payload.kv`) under a hash and returns `{ cssHref }` for `RenderLayout`; the plugin serves it at `{api}/builder/page-css/<hash>.css`, cached by the browser for a year. `RenderLayout` renders it as a `<link>` that React puts in the `<head>` after the other stylesheets, and switches it off while Next.js keeps its page hidden (as `ActiveStyle` does). When the store fails, it returns `{ css }`, so the page keeps a `<style>` tag. A sheet that no page rendered and no browser asked for in 30 days is deleted. Use it for published pages; keep `css` for drafts. Needs the `payload-kv` table, which Payload's own migrations create.
- **`withBlockShape(Component)`** (`payload-canvas/react`): a client block component marked with it gets `blockShape(block)` on the site, with only the outline of the blocks inside it (ids, types, `hidden`, the item count of a list) instead of their text, classes and loaded documents. Those blocks render on the server into `slots` anyway, but the full block went into the page's payload too: a carousel of profiles carried every profile (96 KB on one page). The built-in accordion, carousel, popup, tabs, tab, filter link and menu are marked.

## [0.6.36] - 2026-12-08

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.36`.

### Fixed

- **`$item|label` in a repeat over a hasMany select shows the option label.** The `label` formatter skipped every path that starts with `$`, so `$item` gave the stored value. `$item` (and `$item.<field>` of an array row) now takes its options from the repeat's `path` field, on the site and on the canvas; a repeat path with row numbers, or with `$page.` at a template's top level, finds the same field.
- **A fixed `attrs.style` value is kept.** Normalising a layout (every save and load) kept only `id`, `ariaLabel`, `ariaHidden` and `data` of `attrs`, so a stored CSS variable such as `{ "--m": "1" }` was dropped, while `$attrs.style.*` bindings still rendered. Normalising keeps `style` now (a bad variable drops only itself). The block JSON schema, the MCP `attrs` argument and the AI assistant's tools take `style` too, and the version diff lists changed variables.
- **Page links land at the list after a new route.** With `pagePath`, a click from `/blog` to `/blog/page/2` could end at the top of the page: the pager scrolled only when the list's top was above the screen. It now always scrolls the list's top to the top of the screen (minding `scroll-margin-top` and `scroll-padding-top`), checks again after the router and page transitions, and keeps the request in `sessionStorage` for 10 seconds, so a router fallback that loads the whole page still lands at the list.

## [0.6.35] - 2026-12-08

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.35`.

### Added

- **Bind a block's HTML attributes.** Binding keys that start with `$attrs.` set the element's attributes instead of props: `$attrs.id` (a text becomes a valid id, "Brand & Strategy" gives `brand-strategy`), `$attrs.ariaLabel`, `$attrs.data.<name>` and `$attrs.style.--<name>`. They work in templates and in list and repeat items (each row its own values; a bound id stays on every row), on the site, on the canvas and on server-rendered canvas blocks. A value that does not fit leaves the literal attribute. `validateBindings` flags a key that names no attribute. The Advanced tab has bind buttons on the ARIA label and the HTML id, and **Bound CSS variable**. Helpers in `payload-canvas/core`: `ATTRS_BINDING_PREFIX`, `isAttrsBinding`, `attrsBindingTarget`, `withBoundAttr`, `toHtmlId`.
- **CSS variables on a block:** `attrs.style` (`{ "--paint": "#c2410c" }`), with a **CSS variables** field in the Advanced tab's Code group. `BlockComponentProps.attributes` is now `BlockElementAttributes`: the variables come as a `style` object, so spreading the attributes applies them. A component that sets its own `style` merges them with `mergeStyle(attributes.style, own)` (`payload-canvas/react` and `payload-canvas/blocks/client`); the built-in components do.
- **The `label` formatter:** `industry|label` shows a select or radio option's label instead of its value; a hasMany select joins the labels with ", " or with the argument (`tags|label:/`). It reads the options from `bindingRelations` (which now also carries option labels), for the document's fields, related documents and array rows in a repeat. In the Format picker as "Option label". A field named `label` can now only be the first path of a binding.
- **Decorative images:** the image block's `decorative` checkbox renders `alt=""`, even when the block or the media has alt text.
- **Newer and Older links** on a paginated collection list: `prevNext` (`none`, `hide` at the ends, or `disable` there as a `<span aria-disabled="true">`), labels `prevLabel` and `nextLabel` (localized, default "Newer" and "Older"), parts `pagePrev` and `pageNext`, `rel="prev"`/`rel="next"`. They work with `pageParam` and with `pagePath`. `ListPages` carries `previous` and `next`.

## [0.6.34] - 2026-12-08

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.34`.

### Fixed

- **A bound chip no longer says a field is missing when the field exists.** The binding sources dropped virtual fields and fields with `admin.hidden` or `admin.disabled`, at the top level and in array rows. So a block in a repeat bound to a hidden virtual row field (filled by an `afterRead` hook) showed "<Collection> has no field …", while the site rendered the value. These fields are bindable now, and the picker lists them. `hidden: true` fields (Payload never sends them) and the plugin's own fields (including its hidden builder config field) stay out. `dataFields` takes `{ withVirtual: true }`.

## [0.6.33] - 2026-12-08

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.33`.

### Added

- **Page numbers in the path.** `loadLayoutData` takes `pagePath` (`'/blog/page/{page}'`, `PAGE_TOKEN`) and `currentPage` (the number the route read from its path). Paginated lists that use `page` then link to `/blog/page/2`, with page 1 at `path` (`/blog`), and show `currentPage`; `?page=` is ignored. Lists with their own `pageParam` keep `?<param>=N` on the current address. Filter links go to `path`, so a new filter starts at page 1 (the runtime `$basePath` prop, `LIST_BASE_PATH_PROP`). `pageLinks` takes the pattern as a sixth argument and `withPageParams` the base path as a third.
- **`ListPages.totalPages`,** and `loadedLists(layout)` gives each paginated list its `pages`, so a route can send a 404 for a page past the last. A paginated list now always carries `$pages`, also with one page.

### Changed

- **Filter links use the site's link component.** With `RenderLayout`'s `linkComponent`, the filter link is `next/link` with `scroll={false}` (marked with `withClientLinks`): a filter changes the list without a page load and keeps the scroll position. Its `aria-current` follows client-side navigation (the Navigation API's `currententrychange`, and `popstate`), with no hydration mismatch. Plain `<a href>` without JavaScript and on the canvas.
- **Page links use the site's link component.** The collection list's page links are a client `Pager`: `next/link` with `linkComponent` set, keeping the scroll position and then scrolling the top of the list into view when it is above the screen. Plain `<a href>` otherwise.

### Fixed

- **Bindings to an array row's `id`.** The binding sources list `id` for every array field's rows ("Row ID"), so the inspector no longer says the collection has no field "id".
- **Server blocks inside list and repeat items on the canvas** get the item's values (`$index`, the row's fields and `id`). The canvas sent the stored block, and the server bound it to the page's document, where `$index` and the row do not exist. `$index` bound to a number prop is a number; a text prop gets text.

## [0.6.32] - 2026-12-04

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.32`.

Page builder fixes from a design review. The editor is now easier to read for people who edit content, and safer on a laptop.

### Changed

- **Big edits show a message with Undo.** Deleting, adding, duplicating or pasting a block shows, for example, "Deleted Hero and 23 blocks inside it · Undo". Only the person who made the change sees it. Undo reverses exactly that change; the message closes when another edit comes after it. Sections added from the library, the "+" picker or an empty page get it too. The message shows at the bottom centre, over the canvas, so it never covers the inspector.
- **The "+" picker no longer highlights Stack when it opens,** so Enter adds nothing by accident. Type or use the arrow keys, then press Enter.
- **On a laptop the canvas shows the Desktop layout shrunk to fit,** not the phone layout. Before, the two panels left about 470 px on a 1366 px screen, and the canvas showed the base (phone) layout. Buttons at both ends of the bottom bar and Ctrl+\ (⌘\ on a Mac) hide and show the side panels; the editor remembers the choice.
- **The top bar fits at 1366 px.** The page status and the save state read as one status ("Changed · Saved 10 Nov"). Unpublish has its own icon. The page settings drawer shows the ID at the bottom.
- **One control picks the screen size, as in Webflow.** The top bar holds one row of device icons: All screens, Phone, Large phone, Tablet, Laptop, Desktop and Wide screen. A click sizes the canvas and switches the screen size the Styles panel edits, so what you see is what you style. All screens (the default) fills the free space and edits the styles every size gets; Phone shows a 390 px canvas with the same styles. A typed or dragged width edits the screen size that starts at that width, and the override popover ("Edit for Tablet") sizes the canvas too. The Styles panel no longer has its own row: its first line says what it edits ("Editing this block for Tablet, 768 px and up", with `md:` as a hint for developers), and "Also styled for Laptop, Desktop" links to the wider sizes where the block has styles. Screen sizes use these device names everywhere, with the width as a hint.
- **The Styles panel uses plain words.** Display and Wrap show words, Align X and Align Y name their sides, scale steps show their size in pixels ("5xl 48px"), and a **?** button next to the State select explains the label colours (set here, inherited, not set, changed at a wider size), with a sample label in each colour. The top of the panel is one row: the screen size (the top bar's icon and name) and the State select. "Also styled for Tablet" shows under it only when another size has styles. The panel writes exactly the same classes as before.
- **Classes and custom CSS moved to a Code section** at the bottom of the Styles panel, closed by default. In the Advanced tab, HTML id and data attributes sit in a folded Code group.
- **The Advanced tab can hide a block on phones, tablets or desktops.** The switches write the same Display classes as the Styles panel.
- **Layers rows show what a block holds** when it has no name: "Stack · Websites your team can change", "2 × Article", "Heading, Text". Stored names do not change.
- **Clearer names and icons.** "Preview as client" is now **Edit as client**, with its own icon. A saved section that stays in sync is called a saved section everywhere ("Component" is gone). "Sticky runway" is now **Sticky scroll section** ("Runway length" is **Scroll length**), and "Disclosure" is **Collapsible**. Block types and field names do not change. Each form field type has its own icon, and form fields show Label before Name. The image block's "Sizes" is "Width on screen", and "Load first" explains itself.
- **Keyboard shortcuts come in groups** (Select, Edit, Copy and paste, Panels and page, Comments), with a link to the guide. The inspector's empty state shows five tips.
- **Comment mode says it is on:** a bar at the top of the canvas with a Done button. The single key C turns it on.
- **Readability:** placeholders and quiet text pass WCAG AA contrast (4.1:1 before), help text under the block name is no longer 11 px, and the assistant's input shows one focus ring. Style labels use Australian English (Centre, Capitalise, Colour).
- **The image panel says when a picture's file is missing on the server,** instead of a broken thumbnail.

### Fixed

- **The inspector shows only the tabs that change something.** A saved section that stays in sync showed Styles and Motion tabs that sent you back to Content. It now has Content and Advanced (Hide), and Advanced leaves out ARIA, the id and data attributes, which a saved section has no element for. Any block with `styles: false` and no parts has no Styles tab; with parts, Styles opens on the part select. Under the content, one line says why there is no Styles tab: the saved section, the site's code, or a page that keeps only content (a Payload blocks field).
- **The Styles tab says when a component drops its classes.** When no element of the selected block on the canvas has the block's classes (`builder-css`), the tab shows "Changes here do not show on the canvas" and what a developer must change. Before, edits did nothing and gave no reason.
- **An empty image, video or custom code block shows its classes on the canvas.** The grey box's inline styles hid the block's background, border, corners, display, text colour and fixed size. Each of them now gives way to a class that sets the same thing, at any screen size or state.
- **Long names and titles no longer break the editor.** Tested with a worst-case page (`pnpm seed:worst-case` in the starter: long and unbreakable names, one-letter names, emoji, right-to-left text, markup in names, twelve levels of nesting, an empty page, one block and 801 blocks). A long page title no longer pushes the save state out of its pill and under the Undo button: the title gives way and ends in "…". Long block names end in "…" in Layers (the row's icons and actions stay in view), on the canvas name tag (at most 280 px) and in the selection path. A deep selection path shows the first level, "…" with a menu of the levels between, and the last two. Undo messages cut a long name to 40 characters. Presence initials no longer cut an emoji in half.
- **The editor no longer jumps while it loads.** The canvas and the right panel jumped about 95 px a second after the page appeared, when the stored panel sizes arrived from local storage. The editor now mirrors the panel sizes and hidden panels in a cookie (`payload-builder-layout`), and the server renders the first paint with them (the first visit after the update still jumps once). In the Sections tab the saved sections no longer push the other groups down when they arrive: their group keeps the room the last load needed (up to three cards). The zoom label in the bottom bar keeps one width, so the − and + buttons stay under the pointer while you zoom. The Styles tab's warning about a component that drops its classes shows at once, not a moment after the click.
- **Touch screens and phones.** On a tablet or a touch laptop, a tap no longer flashes grey, acts without the double-tap wait, and a long press on a button or a tab no longer selects its label. The page no longer bounces or pulls to refresh while the editor is open. Below 768 px the editor shows "The page builder needs a wider screen" with links to the document's fields and the list, instead of a squeezed editor. Popovers size to the visible screen (`dvh`).
- **Calmer motion in the editor.** Zoom is instant (Ctrl + and −, the zoom buttons and screen sizes animated the canvas for 280 ms, and the selection outline lagged behind it). The "+" between blocks shows at once instead of growing in each time the pointer nears an edge. The canvas resize handle grows with `scale` instead of animating its height. With Reduce Motion on, popovers and menus fade without moving, and the canvas jumps to a selected block instead of scrolling smoothly. Hover lifts on avatars and comment pins apply to a mouse only, so a tap no longer leaves them raised. The assistant's send button presses in less (0.97).
- **Outlines stay on their blocks while animations play.** With **Play animations** on, the canvas measured a block while its entrance was still sliding it in (a hero text's fade-up starts 16 px low), and the selection outline stayed there after the block landed, until something else made the canvas measure again. The motion runtime now reports each entrance, hover and press that ends (`startMotion({ onSettle })`), and the canvas measures again then.
- **Page settings puts sidebar fields under the main fields.** Payload shows fields with `admin.position: 'sidebar'` in a column of their own (at least 325 px wide) and stacks them only when the window is narrower than 1024 px. The settings drawer is at most 720 px wide, so on a large screen both columns were cramped. In the drawer the sidebar fields now always follow the main fields, in one column.
- **The Code section has one heading.** The section heading and the Classes label inside it looked like two nested sections, and a second divider line sat 8 px under the one above it. The "⋯" menu (New class, Manage classes, Import, Edit as text) moved into the Code heading, the inner label is gone, and the heading counts the classes in the field or says "No other classes" (it said "Classes and CSS", but a block has no CSS box: custom CSS shows only while you edit an editable class).
- **Folds in the Content tab close as smoothly as they open.** Array rows (the Menu block's links and other lists of items) opened with a height animation but snapped shut: their fields left the moment the row closed, so the height had nothing to shrink. The fields now stay until the 300 ms close ends. Collapsible field groups (such as **Labels** on the Carousel, Popup and Tabs blocks) and the Form block's settings sections (General, After submit, Mail, Spam protection) now open and close with a 200 ms height animation in every browser, and the field groups show a chevron instead of the browser's triangle. With reduced motion the field groups and sections open and close at once.
- **Small details.** Icon buttons press in (scale 0.95) the moment they are pressed; the Publish button darkens instead, so its two halves stay joined. Moving along a toolbar, the next tooltip shows at once and without its fade. Menus open in 120 ms on the editor's ease-out curve, which is now a stronger one (`cubic-bezier(0.23, 1, 0.32, 1)`).

## [0.6.31] - 2026-12-04

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.31`.

### Fixed

- **Open editors now get the layout changes of a publish that writes forms.** The form sync calls the Local API with the save's `req` (it reads and writes the forms). Payload then gives the request a new `context` object, a copy of the old one. The save hook recorded the layout changes in the old object, and the after-change hook read the new one, so open editors never got them: after a publish that saved an edited saved form ("Edit fields here"), the editor kept the copy, and its next save stored it in the draft again. A form built on the page had the same problem with its new form id. The save hook now records the changes in both objects. 0.6.30 fixed only half of it (removed blocks).

## [0.6.30] - 2026-12-04

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.30`.

### Fixed

- **After a publish that saves an edited saved form ("Edit fields here"), open editors drop the copy too.** The publish cleared the copy in the stored page, but the live session took over only the changed props of a save's hooks, not removed blocks. The editor kept showing the copied fields, and its next save would have stored them in the draft again. `hookChangeOps` now also removes the blocks a save removed (the outermost ones), unless someone changed them since the save.

## [0.6.29] - 2026-12-04

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.29`.

### Added

- **Edit a saved form on the page that shows it.** A Form block in "Use a saved form" mode is marked **Shared form**, with the form's name and how many documents show it. **Edit fields here** puts a copy of the form's fields (hidden fields too) and settings in the block: select, edit, add, remove and reorder the fields on the canvas and in Layers, and edit the settings in the right panel. The page's **Publish** writes the copy to the form and clears it, so the published page stores only `mode: 'saved'` and `form: <id>`, and the form stays the one source for every page and anything else that reads it. Until the publish the copy lives only in the page's draft, so a draft never changes the live form. **Discard changes** drops the copy. A publish that would overwrite a change made to the form somewhere else since the copy was made stops with a message. Only users who may update the forms collection get **Edit fields here**, and the publish writes the form with the publishing user's access. A selected field's name tag says **Shared form**. See the README, "Edit a saved form on the page".
- The Form block's hidden `formEdit` prop (`FORM_EDIT_PROP`, `formEditOf`, `isSavedFormEdit`, the `FormEdit` type) and the helpers `savedFormEditContent`, `planSavedFormEdit`, `savedFormEdits`, `withoutSavedFormEdit(s)`, all in `payload-canvas/forms`.
- The claim endpoint (`POST {api}/builder/live/:collection/:id/form-claim`) takes `intent: 'info'` (the form's title, usage and whether the user may edit it) and `intent: 'edit'` (the copy).
- `builderCondition` takes `{ any: [...] }`: the field shows when one of the conditions holds. New core export: `conditionFields`.

### Changed

- `formBlockView` shows the edited settings of a saved form edited on the page over the stored ones.
- The Form block's settings sections show for a saved form that holds a copy (they stay hidden for a read-only saved form).

### Notes

- A report said that field blocks in the form builder could not be selected on the canvas, only in Layers. On 0.6.26 and later a click selects every field type, in the form builder and in a Form block on a page (checked in a browser). The reload loop that 0.6.25 fixed matches the report: while nothing was selected, the right panel showed the form's settings with their rich text fields, and the editor reloaded about twice a second, so a click on the canvas was lost. A click in Layers selected a field, the panel showed the field instead, and the loop stopped.

## [0.6.28] - 2026-12-04

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.28`.

### Security

- **Related documents on a page load with the visitor's access.** `loadLayoutData` loaded every relationship and upload prop with full access, so the whole document went into the page's HTML. A custom block with a relationship to users, or to any collection with private fields, sent those fields to every visitor. Now related documents load with `overrideAccess: false` and `options.user`, like collection lists. A document the visitor may not read stays an ID, and a failed read is logged and does not stop the page. Live saved sections still load in full (only their `blocks`), because the saved sections collection is readable only by signed-in users but its blocks are part of the page. The documents inside those blocks load with the visitor's access. **Upgrade:** pass the signed-in user as `user` to `loadLayoutData` in draft mode and in previews. Without it, related drafts and documents that only signed-in users may read stay IDs there.
- **A form's redirect goes only to a site path or an http(s) address.** `CanvasForm` followed any stored address, so a `javascript:` address ran in the visitor's browser. `safeRedirectUrl` in `payload-canvas/forms` now checks every redirect, in the browser and in the starter's no-JavaScript route.
- **Posts without a fill time skip that check only when Turnstile checks the form.** Since 0.6.21 a public post without spam values skipped the minimum fill time. With the default options (no Turnstile, no trusted IP header), a bot that posted straight to `/api/form-submissions` passed every check. Now a post without `spam.elapsedMs` skips the fill time only when Turnstile is on for the form and both keys are set. Without Turnstile it counts as too fast, as before 0.6.21. This also fixes posts that send only a Turnstile token (`spam: { token }`): before, they counted as too fast even when Turnstile passed. `requireSpamValues` now checks the time on every post, also with Turnstile. **Upgrade:** your own code that posts to a form without Turnstile sends `spam.elapsedMs`, or that form sets its minimum fill time to 0.

### Fixed

- **Publish no longer fails with "is required" for a block field that its condition hides.** Since 0.6.17 the inspector hides a block field whose simple `admin.condition` it can read, but the save hook, publish, the live editor, MCP and the assistant still counted the field as shown. A required field the editor could not see blocked Publish. The plugin now converts the conditions once, where it prepares the blocks, and every check reads the same list as the inspector.
- **A form that redirects to a page goes to that page.** The form builder stores a redirect to a page as a reference, but the renderer read only the stored address, so the visitor saw the message or went to an old address. `loadLayoutData` now turns the reference into the page's address (`resolveLink`, else the collection's `url` option) before the form reaches the browser. A page that cannot be loaded gives no redirect, and the message shows. **Upgrade:** a site with its own no-JavaScript form route uses `resolveFormRedirect` from `payload-canvas/react/server`.
- **The focal point picker saves the point you click.** The picker drew portrait and square pictures with empty bars beside them and counted the bars as part of the picture, so the saved point was off (a click at 25% across saved about 38%). The picker now draws the picture at its own shape and measures the click on the picture. It uses the smallest copy of the picture with the same shape, never a cropped thumbnail.
- **`canvas:css` no longer stops on a collection with versions but no drafts.** It asked for the `latest` versions, a field that only drafts have. Without drafts it now reads no versions in `latest` mode: the newest version holds the same layout as the document.

### Added

- `safeRedirectUrl`, `formRedirectUrl`, `formRedirectReference` and `publicFormRedirect` in `payload-canvas/forms`; `resolveFormRedirect` in `payload-canvas/react/server`.

## [0.6.27] - 2026-12-04

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.27`.

### Fixed

- **The canvas no longer shows a white frame while it loads.** The frame behind the iframe was always white (`background: #fff`), and the iframe showed the empty page before the layout. On a dark site the editor saw a white box for one to three seconds and could not tell a slow canvas from a broken one. Now the iframe stays invisible until the canvas shows the layout, and the frame shows **Loading canvas** with a short moving line. The loading state shows only after a quarter of a second, so a fast load shows none. The frame and the loading state use the colors of the canvas page from its last load: the canvas sends its background, text color and `color-scheme` with a new `painted` message, and the browser keeps them for that canvas route. Before the first load the frame uses the admin's colors. The iframe gets the page's `color-scheme`, so the browser paints no backdrop of its own. After 20 seconds without the layout, the canvas shows anyway, so an error in it is visible. Reduced motion: the line does not move.

### Changed

- **The canvas asks its server action less often when it opens.** Next.js runs the server actions of a page one after another, so the frame request waited for the page data request. The canvas now sends requests that wait together as one call (`batchedServer`): the page data and the frame come in one call, and the sample document and the page data load once for both. `createCanvasServer` answers the new request kind `{ kind: 'batch', requests }` with `{ kind: 'batch', responses }`. An app's action that passes the request on to `createCanvasServer` needs no change. An action that handles the kinds itself and does not answer a batch gets each request alone, as before.
- **Server-rendered blocks ask at once on the first render.** The 250 ms wait is for edits; before, the first render of the page waited for it too.
- The `ready` message carries `load` (the page load's `performance.timeOrigin`), so the editor knows when the canvas page loaded again.

### Added

- `CanvasServerSingleRequest`, `MAX_BATCH_REQUESTS` and the `batch` request and response kinds in `payload-canvas/react/server`'s types; `CanvasGround` in `payload-canvas/protocol`.

## [0.6.26] - 2026-12-04

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.26`.

### Security

- **A page no longer sends a form's emails to the browser.** `loadLayoutData` loads the form a Form block names with the Local API, so it got the whole document. Form blocks are client components, so their props go into the page's HTML. A "Use a saved form" block sent the form's emails (recipients, CC, BCC, subjects and bodies) and its spam settings to every visitor. A "Build here" block sent its own stored emails the same way. `loadLayoutData` now runs `withPublicForms` last. It keeps a saved form's id, title, fields, submit button label, confirmation, redirect address and Turnstile site key (`publicFormDoc`). A "Build here" block keeps its title, submit button label, confirmation and redirect, and loses every other setting of the forms collection. Nothing changes for a site's renderer: `formBlockView` and `CanvasForm` read only these keys. The canvas, MCP tools and collection lists were not affected: the first two need a signed-in user, and lists load with the visitor's access, which hides `emails`.

### Added

- `publicFormDoc(doc)` and `withPublicForms(layout, settings)` in `payload-canvas/forms`, for code of your own that sends a form to the browser.

## [0.6.25] - 2026-12-04

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.25`.

### Fixed

- **The editor no longer reloads again and again when a rich text field is in the right panel** (in development). Payload's Lexical field (`RenderLexical`) arrives from the server and suspends while it loads. The editor had no Suspense boundary, so the admin page's boundary waited. In Strict Mode, React runs every effect inside a boundary again when it shows its content, and that closed the editor's live session: the editor showed its loading state, the panels mounted again and the field suspended again. A form's settings hold two rich text fields (the confirmation message and the email message), so the form editor reloaded about twice a second. Each rich text field now has its own boundary with a placeholder, and the editor's panels and canvas have one too (`EditorBody`), so only the part that loads waits and the live session stays open.

## [0.6.24] - 2026-12-04

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.24`.

### Added

- **A site's own pause button for tabs.** `builtinComponents({ tabsPause })` takes a component that renders the autoplay pause button. It gets `state` (`playing` or `paused`), `label` (the pause or play label) and `buttonProps` to spread on its `<button>`. The tabs put it in a box with the `pause` part's classes. On the site it must be a client component. New types: `TabsPauseProps`, `TabsPauseComponent`, `TabsPlayState`.
- **`data-state` on autoplaying tabs.** The tabs block and its pause button have `data-state="playing"` or `"paused"`, so `data-[state=paused]:` classes style them.
- **A `panels` part on the tabs block** (the box around the panels). A new tabs block gives it `min-w-0 flex-auto`.
- **The next panel's pictures load ahead.** While autoplay runs (only while the block is on screen), the lazy images of the next panel become eager and decode, so the panel shows its pictures when it opens.

### Changed

- **A tab with blocks in its `item` slot is a `<div role="tab">`, not a `<button>`.** A button may hold only phrasing content, so headings and paragraphs in it were invalid HTML. The tab's accessible name is its `label` (`aria-label`); its blocks are its description (`aria-describedby`, on a wrapper with `display: contents`). Enter and Space open it. Tabs with only a label stay buttons.
- **Autoplay: a mouse must rest on a tab for 150 ms to open it** (`TABS_HOVER_DELAY_MS`). A pointer that crosses other names on its way to the panel opens none of them.
- **Part classes now set the display and size of the progress line and the panel box.** The progress line's inline `display: block` and the panel box's inline `flex: 1 1 auto; min-width: 0` apply only when the part has no classes. A progress line with classes and without `absolute` needs `block`; a panel box with classes needs its own size classes, for example `min-w-0 flex-auto`.

## [0.6.23] - 2026-12-04

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.23`.

### Added

- **Blocks in a tab.** The `tab` block has an `item` slot: blocks shown in the tab itself, in place of its `label`, for example a heading and a line of text. The slot refuses links and other controls (the tab is a `<button>`). On the canvas a click on a block in a tab selects the block and opens the tab.
- **Tabs autoplay.** `autoplay` and `seconds` (default 5) open the next tab while the block is on screen, with a pause button (part `pause`) and a line on the open tab that fills over the time (part `progress`). Pointing at a tab with a mouse opens it. Autoplay holds while a mouse is over the block, while the focus is in it, and while it is off screen. It stops when the visitor picks a tab or presses pause, and starts paused with reduced motion. The editor never autoplays. New labels: `pauseLabel`, `playLabel`.
- **Tabs as a list on small screens.** `stackBelow` (`sm`, `md`, `lg` or `xl`): below that width each tab shows with its panel under it, all open, with no tab roles and no autoplay. A small stylesheet that the block adds once per page sets the layout, so it is right from the first paint.
- **Pin while the parent scrolls.** The Styles panel's Layout section has **Pin** and **Pin top**: `sticky`, a top offset and `self-start` at the edited breakpoint, in one undo step. The top takes a spacing step, a length or a variable. Turning it off at a breakpoint where a smaller one pins writes `static` and `self-auto`. New core exports: `pinAt`, `setPin`, `pinTopValue`, `PinState`.

### Changed

- **The tabs block renders its tabs from the tab blocks.** Each `tab` block renders its own button in the tab row and its panel in the panel box, so a tab can hold blocks. The HTML of existing tabs stays the same, with a new `data-tab-for` attribute on each tab and `data-tabs` on the block.
- A new tabs block's `tab` part starts with `relative`, for the progress line.

## [0.6.22] - 2026-12-03

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.22`.

### Added

- **`pnpm payload canvas:upgrade`** runs every block definition's `upgrade` on every stored layout: the documents (published pages), their drafts and older versions, the templates and the saved sections. Before, `upgrade` ran only when the builder opened a layout, so a published page kept the old shape until someone published it again. The command compiles the CSS of each changed layout when the upgrade changed its classes, and refreshes the "Used in" records. Server helper: `upgradeStoredLayouts(payload, options)`.
- **`pnpm payload canvas:css`** compiles the stored `<field>Css` of every layout again where it is out of date, for example after a database change renamed classes in stored layouts. `force` compiles every layout. Server helper: `recompileStoredCss(payload, options)`.
- Both commands are a dry run unless you add the word `write`. They write only the changed rows, and only the layout and CSS fields, through the database adapter: no hooks, no new versions, `_status` and `updatedAt` stay. Other words: `force`, `collections=a,b`, `versions=all|latest|none`. New exports: `formatStoredLayoutsReport`, `UPGRADE_COMMAND`, `CSS_COMMAND`, the report and option types. The plugin adds the commands to `config.bin`; an app command with the same key wins. See the README, "Stored layouts: upgrade and compile again".
- **`theme.darkSelector`** sets where the design variables' dark values apply: a selector or a list, for example `'[data-tone=dark]'`. Default `.dark`, as before. `ThemeStyle`, the canvas and the theme endpoint use it. A value that is not a selector stops the app at startup. New exports from `payload-canvas/theme`: `darkRuleSelector`, `resolveDarkSelectors`, `DEFAULT_DARK_SELECTOR`, `ThemeCssOptions`; `themeCss` and `themeOutput` take `{ darkSelector }`.
- **README: "Your component CSS and cascade layers".** What wins between your component CSS and the classes stored on blocks, unlayered or in `@layer components`, and how to keep a component's spacing safe (`gap` on the container, a custom property the component owns).

### Changed

- **One CSS path for the save hook, `migrateBlocksField` and the new commands** (`layoutCssContext`, `layoutCssKey`, `compileLayoutCss`). `migrateBlocksField` now leaves out the editable class names and hashes the theme's variable names, as the save hook does, so the first save after a migration does not compile again.

## [0.6.21] - 2026-12-03

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.21`.

### Added

- **`payload-canvas/forms/react`: the running form for a site's own renderer.** It holds the answers, the checks, the display conditions, the spam values and the submission, so a site writes only its field views. `CanvasForm` (the `<form>` element, the honeypot and the context), `useCanvasForm` (the same state without markup), `useFormField` (one field block: shown, preview, value, error, change handler, conditions note, classes), `useFormSubmit` (the Submit button block: label, state, the refused submission's problems, the Turnstile key and token setter), `formBlockView` (pure: everything the Form block component needs from its props) and the pure helpers (`initialFormValues`, `formInputProblem`, `formAnswerText`, `formSubmissionBody`, `formRefusal`, `richTextToPlain`). Answers can live outside the form: `values` and `onValueChange`. Only the form's own fields are sent. The starter's form renderer uses it now. See the README, "Render forms with your own components".
- **`FormLookProvider`** gives the form-wide part classes and a site's look name to field blocks outside a running form, such as the form builder's page frame. The README explains why the frame cannot pass them as props.
- **A built-in `checkboxes` field type** (`moreFormFields.checkboxes`, `checkboxesFormField`): several options, each with its own box. The answer is the ticked values joined by `", "`. **Required**, **Fewest picks**, **Most picks** and **Accept other answers** are checked on the site and by `formSubmissionConditions`. It takes **Display** (list, inline, buttons, cards), description, label visibility and an error message. New exports: `formPicks`, `CHECKBOXES_FIELD_TYPE`. A site that spreads `moreFormFields` gets the new type: without `blocksAsJSON`, production needs a migration.
- **`spamProtectionField({ defaults })`** sets the spam settings new forms start with, for example `{ turnstile: true }`. **`formSpamProtection({ defaults })`** applies the same object to forms saved before the field existed. New exports: `spamDefaults`, `FormSpamDefaults`; `spamSettings(value, defaults)` takes them as a second argument.
- **`FORM_CHECKED_CONTEXT`**: server code that checked the answers itself sets `context[FORM_CHECKED_CONTEXT]` on its `payload.create`, and `formSubmissionConditions` leaves that submission alone.
- **`formSpamProtection({ requireSpamValues: true })`** keeps the old rule: a public post without `spam` values fails the minimum fill time.

### Changed

- **Turnstile reads `NEXT_PUBLIC_TURNSTILE_SITE_KEY` too.** The site key is `TURNSTILE_SITE_KEY`, else `NEXT_PUBLIC_TURNSTILE_SITE_KEY`. The secret key stays `TURNSTILE_SECRET_KEY`.
- **A public post with no `spam` values skips the minimum fill time.** Before, every plain REST post was refused as too fast. The honeypot, Turnstile and the rate limit still apply, and a post that sends `spam` without a time is still too fast, so the site's form is checked as before.
- **`withFormConditions` and `withFormFieldSettings` take the form-builder plugin's field types as they are** (a block or a function), so `withFormFieldSettings(withFormConditions(fields.text))` needs no cast. A function (`payment`, `upload`) throws with advice: call it first.
- **Two blocks with the type `form`** (a site block next to `formBlocks()` with `forms` on) stop with a message that explains the clash and the two ways out. The README has a migration note, "A site block with the type `form`".

## [0.6.20] - 2026-12-03

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.20`.

### Added

- **Scroll progress.** A new motion kind, `motion.progress`, writes a number from 0 to 1 to a CSS custom property on the block (default `--scroll-progress`) while the page scrolls through a range: `contain`, `cover`, `enter` or `exit`. `start` and `end` move the range by pixels; `curve` bends the value. The block and its children use it in classes, for example `scale-[calc(0.8+var(--scroll-progress,0)*0.2)]`. One `requestAnimationFrame` loop serves every progress block of the page and runs only while the page scrolls; a frame reads one rect per block near the window. Reduced motion: the value is 1. New exports from `payload-canvas/core`: `progressAt`, `progressBounds`, `PROGRESS_RANGES`, `PROGRESS_CURVES`, `PROGRESS_CURVE_INFO`, `DEFAULT_PROGRESS_NAME`, `PROGRESS_NAME`.
- **The sticky runway**, a built-in block (`stickyRunway`): a tall block (`length`, 150vh to 500vh) whose `children` part sticks at `top` and is one window high. It reports its progress while pinned on `--scroll-progress`, and starts the motion runtime itself on the site. Reduced motion: nothing is pinned. The block's AI notes and the README show how to build a film that grows to full screen from it; the starter app has that as the section **Film to full screen**.
- **The Motion tab has a Scroll progress section**, with **Preview at**: a slider that shows the canvas at any point of the progress (a new `motionScrub` canvas message; nothing is saved).

## [0.6.19] - 2026-12-03

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.19`.

### Added

- **The video block has playback modes.** `playback: 'hover'` shows the poster and plays a silent loop while the pointer is over the video or the link around it, or while that link has the focus. `playback: 'dialog'` renders a button (the poster or a silent loop, and a play label) that opens the video with sound and controls in a native modal dialog; YouTube and Vimeo links work there too. New props: `previewVideo` and `previewUrl` (the silent loop), `playLabel`, `title` and `closeLabel`. New parts: `play`, `dialog` and `close`. One hover loop plays at a time: the one before stops and drops its file. Nothing plays for reduced motion, and nothing plays or opens on the canvas. The JavaScript of both modes loads only on pages that use them. See the README, "Video playback modes".
- **A focal point per placement.** The image and video blocks have `focal` (`{ x, y }` in percent). It wins over the media's focal point and over `object-position` classes. The inspector edits it with a click on the picture (the poster for a video), the arrow keys, or two inputs.
- **A link block can hold a video**, for a card whose loop plays on hover. `validateLayout` reports a video in a link that is not in hover mode (`nesting`: it blocks publishing, not drafts).

### Changed

- `focalStyle(doc, focal?)` takes the block's focal point as a second argument.

## [0.6.18] - 2026-12-03

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.18`.

### Added

- **`extendBlock(list, type, patch)` changes one block of a list.** A site can add fields, parts or slots to a default or built-in block without copying it. As an object, `fields` go after the block's own, `parts` and `slots` join the block's own, `classes` are added, and a patch's `upgrade` runs after the block's own. As a function, the patch gets the definition and returns the keys to change. The definition keeps its `upgrade`, `parts` and `ai` text. It throws when the list has no block of the type, so a renamed block shows at once. From `payload-canvas/blocks` and `payload-canvas/core`. See the README, "Change a default block: `extendBlock`".
- **The button can show an icon before or after its label.** `defaultBlocks({ button: { icons: ICON_NAMES } })` adds **Icon** and **Icon side** to the button, with the same names as the icon block. `builtinComponents({ icons })` now holds a `button` component that draws the icon (`buttonComponent(icons)` from `payload-canvas/react`). The icon is decoration, as tall as the text, and takes the classes of the button's new `icon` part. A button without an icon renders the same markup as before.
- **Data attributes on any block.** `block.attrs.data` holds `data-*` attributes by name without `data-` (`{ "morph": "case-1" }` gives `data-morph="case-1"`), for the site's own scripts and link components. The inspector's **Advanced** tab edits them as one `name=value` per line. Names are lower-case letters, digits and `-`; names that start with `block-`, `builder-`, `motion` or `slot` are refused. An update's `data` replaces all data attributes. The MCP tools, the assistant and the layout JSON Schema know the key. New exports from `payload-canvas/core`: `dataNameProblem`, `dataText`, `parseDataText`.
- **Two Styles panel controls.** Size → **More sizing** → **Focus** sets `object-position`: a 3 x 3 grid and an input for any other value (`25% 75%` writes `object-[25%_75%]`). The old corner names (`object-left-top`) light the same cell. Effects → **Backdrop blur** sets `backdrop-blur-*`. The class model reads `object-center` and the other position names as `object-position` now; before, they were classes it did not manage.

## [0.6.17] - 2026-12-03

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.17`.

### Added

- **Collection lists take a tag: `div`, `ul`, `ol` or `none`.** `as: "none"` renders the items as direct children of the parent block (the cells of a grid, the slides of a carousel), as the repeat block already could. `ul` and `ol` are new on both blocks. On the canvas a `none` list is a `display: contents` element marked `data-builder-contents`. New helpers for container blocks that count or measure their children: `listChildren(element)` and `LIST_CHILDREN_SELECTOR` (the children, with the canvas boxes looked through) and `countSlotItems(blocks)` (a `none` list counts as its items), from `payload-canvas/blocks/client` and `payload-canvas/react`. The built-in carousel uses them. See the README, "The tag around the items".
- **Components take select and checkbox properties.** A select (or radio) field with one value and a checkbox can become a property of a saved section. A copy shows the component's value until it picks its own. The property inputs keep the field's help text.
- **`ClassesStyle` works with Cache Components.** It reads the database inside its own `<Suspense>` boundary and takes `payload` as a promise, like `ThemeStyle`. The classes have a cache tag (`classes: { cacheTag }`, default `builder-classes`), cleared with `revalidateTag` when the published stylesheet changes. New exports from `payload-canvas/react/server`: `ClassesTags`, `classesCacheTag`, `DEFAULT_CLASSES_CACHE_TAG`, and `ThemeTags`.
- **The canvas asks for the page frame again when its tab becomes visible**, so a header or footer part saved in another tab shows.
- **The inspector opens on the right tab for blocks whose look comes from their props.** New `BlockDefinition.defaultTab` (`'content'` or `'styles'`). Without it, a block with fields and no default classes opens on Content (among the built-in blocks: image, list item, field and tab). A tab picked by hand is kept per block type. Every block with slots counts as a container in the Styles panel. When the Style target is a part, the canvas outlines that part.
- **Layers has a search field and "Collapse to top sections".** With one page wrapper block at the root, its children count as the sections. Large pages: the canvas sends one pointer move per animation frame, the editor looks up block rects in a map, and the broken-binding check skips pages without templates or lists. On a 245-block service page, one pointer move went from 75–135 µs to 47–85 µs, and the binding check on a page with 72 bound blocks from 535–719 µs to 93–136 µs.

### Fixed

- **`admin.condition` on the fields of `defineBlock` blocks works in the inspector.** The plugin sent the block definitions to the editor as JSON, which drops functions, so such fields always showed. Now a condition that tests one sibling field becomes a JSON rule, as for existing Payload blocks. The server lists, at startup, each block field whose condition it cannot read.
- **A change in a stylesheet that the CSS entry imports reaches the CSS.** The compile caches, the style tokens and the saved page's CSS hash read only the entry file. A change in `tones.css` (imported by `globals.css`) kept the old CSS until a restart or a change in the entry. `tracingIncludes(entry)` now also lists the local stylesheets the entry imports.
- **On the site, props load only published documents of collections with drafts.** A link to a page that was never published got the draft's address; now it has no `href`. Draft mode and the canvas still load drafts.
- **The canvas shows a page's header and footer parts with their own breakpoints.** The parts' stylesheet and the page's stylesheet each held some of the same classes, so a page's `hidden` came after a header's `md:flex`. Now the canvas compiles the parts' classes with the page's into one sheet and switches the parts' own sheet off.
- **A page with `frame: true` waits for its frame on the canvas**, as pages with regions do. It no longer shows bare and then jumps when the header arrives.
- **Outlines follow blocks inside live saved sections and lists without a wrapper.** The canvas watched the size of their `display: contents` element, which never reports one. It now watches their children.
- **`compilePageCss` reads saved sections once.** Given the layouts `loadLayoutData` returned, it keeps the sections in them (`attachSections(…, { keepLoaded: true })`) instead of loading them again.
- **More than 100 server-rendered blocks all render on the canvas.** The server takes 100 blocks per request; the canvas now sends the rest in the next requests. Before, they showed "No answer from the server".
- **Empty slots and loading boxes read on dark grounds.** They used black at low opacity. They now mix the text colour around them (`currentColor`).
- **A copy of an older saved section finds its section.** The editor loads the newest 200 saved sections. A copy of an older one said "This component was deleted"; it now loads its section by id. **Detach section** does the same.

## [0.6.16] - 2026-12-03

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.16`.

### Added

- **The canvas can show the site's header and footer around a page.** Many sites render every page between a header and a footer that are documents of their own (for example a "template parts" collection). The canvas showed the page's layout alone. New collection option `frame: true` (and `templates.frame` for templates): the canvas asks the app's page frame (`createCanvasServer({ frame })`) also without regions. The frame gets a new `part` mark: `part({ collection, id, label }, node)` marks a part that shows another builder document. The editor shows the part read only, with a dashed outline and its name. A click selects it, and **Edit** (in the action bar and the inspector) opens it in the builder; **Back** returns to the page. `sitePart` is the site's version: it returns the node as it is. New exports: `sitePart`, `PartMark`, `FramePart` (from `payload-canvas/react` and `payload-canvas/react/server`) and `PART_ATTRIBUTE` (from `payload-canvas/react`). See the README, "The site's header and footer on the canvas".

### Fixed

- **A server-rendered block inside a live saved section renders on the canvas.** The canvas looked for each server block in the stored layout, where a saved section's blocks are not (they come in with the data loading, `attachSections`). Such a block never asked the server and showed its gray "loading" box for ever, for example a contact section saved as a component and placed on every page. Now the canvas sends server blocks from the stored layout with the saved sections' blocks put in. Section thumbnails do the same.

## [0.6.15] - 2026-12-03

`payload-canvas` only.

### Fixed

- **An autoplaying video downloads its file only after the page has painted.** It waited for the load event and an idle callback. While hydration keeps the main thread busy, both can come before the first paint, so the video download started before the poster showed. Lighthouse then counted the video in the page's Largest Contentful Paint: on one home page the video fetch started at 679 ms, the first paint came at 680 ms, and the simulated LCP was 4.2 s. Now the video also waits for the second animation frame after load, which runs only after the browser has painted a frame.

## [0.6.14] - 2026-12-02

`create-payload-canvas` changes only its version and now starts new projects on `payload-canvas@^0.6.14`.

### Fixed

- **The page stylesheet has the classes of the saved sections on the page.** `compilePageCss` compiled only the classes of the page's own layouts. A class used only inside a live saved section (a `sectionRef` block) had no rule on that page, so `m-0 mt-auto` inside a saved section lost `mt-auto` when the page used `m-0` elsewhere. Now `compilePageCss` loads the saved sections each layout shows (nested ones too, one query per level of nesting) and compiles their classes with the rest. Nothing is cached by document, so the next compile after an edit has the new classes. A site that caches its pages should clear them when a saved section changes (`savedSections.hooks`, for example an `afterChange` hook).
- **The Layers panel lists a block's slots in the order of its definition.** It used the stored key order. Postgres `jsonb` sorts object keys by length, so a block with `heading`, `intro` and `content` slots showed Intro, then Content, then Heading. The drag preview in Layers uses the same order. New export: `orderedSlots(block, definition)` from `payload-canvas/core`.
- **A heading's highlighted words match whole words only.** The heading block put the first match of `accent` in `<em>`, also inside another word: the accent "our" coloured part of "Your". Now it matches only where the words stand alone (letters and digits of any script count as word characters). A heading whose accent is only inside other words shows no highlight. New export: `accentAt(text, accent)` from `payload-canvas/core`.

## [0.6.13] - 2026-11-27

`payload-canvas` only.

### Added

- **Publish and Unpublish for the selected rows in the list of a builder collection.** Builder collections turn off Payload's bulk edit, because the write gate refuses a bulk update. Payload then hid Publish and Unpublish together with Edit, so an editor could only delete the ticked rows. The selection bar now shows Publish and Unpublish again, in the same place, with Payload's confirm dialog and toasts. Each document is saved by ID, one after the other, so every save goes through the write gate. "Select all" across pages works: the documents come from the list's filter and search, read with the user's own access. A document that fails (a validation error, a busy document, no access) does not stop the others; a toast lists the failures. Edit stays off. Collections without drafts and users without update permission see no change. Run `payload generate:importmap` after the update: the buttons are the new admin component `payload-canvas/client#BulkStatusActions`.

### Fixed

- **The package's source runs under Turbopack again.** Two imports of `core/clearAgain` had a `.js` ending (since 0.6.6), which an app that compiles the package source (`transpilePackages`, as the repo's starter does) could not resolve. The published build was not affected.

## [0.6.12] - 2026-11-27

`payload-canvas` only.

### Fixed

- **An autoplaying video never downloads its second file.** 0.6.11 tried the main file when the phone copy could not play. A browser that can play neither file then downloaded both: PageSpeed's test browser could not play the phone copy of one site, so it still fetched 0.7 MB and then 3.0 MB. Both files usually have the same format, so the second try could not help. Now a browser that cannot play the picked file keeps the poster and fetches nothing more.

## [0.6.11] - 2026-11-27

`payload-canvas` only. Lighter public pages.

### Changed

- **An autoplaying video loads one file, after the page.** Before, a video with a phone copy listed both files as `<source>` elements with `preload="auto"`. A phone could download both: one site sent 0.7 MB and then 3.0 MB to a phone-size screen. Now the server HTML of an autoplaying video has the poster and no video file. A small script picks one file by screen width, sets it as the `src` when the page has loaded and the browser is idle, and plays it. The poster paints first, as before. A visitor who asks for less motion downloads only the poster (unless the video has controls). A video without a poster does not wait. Videos that the visitor starts, the canvas and embeds do not change. `AutoplayVideo` no longer takes a `preload` prop.

### Added

- **`payload-canvas/blocks/client`**: a small entry for the client components of a site. It holds `filterHref` and its types, and no block definitions. A `'use client'` file that imported `filterHref` from `payload-canvas/blocks` shipped every block definition to each visitor (about 11 KB gzipped on one site). Change that import to `payload-canvas/blocks/client`. `payload-canvas/blocks` keeps the export.

## [0.6.10] - 2026-11-27

`payload-canvas` only.

### Fixed

- **The builder's compile finds `payload-canvas/forms/widths.css` in standalone output.** A `css.entry` that imports the file (as 0.6.9's README says) failed every runtime compile with "Cannot find package payload-canvas": Next's tracer left the package's `package.json` and CSS out of the image. The builder then kept the stored CSS, so new classes got no styles. `tracingIncludes()` now lists both, and step 8 and the form builder section of the README name them.

## [0.6.9] - 2026-11-26

`payload-canvas` only. Fixes from adding the form builder to a site that renders forms with its own components.

### Added

- **Error message setting for form fields.** `withFormFieldSettings` adds **Error message** (`errorMessage`) to every field type that takes an answer. It shows on the Validation tab when **Required** is ticked. When it is set, `formAnswerProblem` and `formSubmissionConditions` show it for an empty answer or an unticked box. A database that stores blocks as JSON (`blocksAsJSON: true`) needs no migration.
- **`payload-canvas/forms/widths.css`** for sites with their own Tailwind build. It is one `@source inline(...)` line with every width class the form builder writes, without a breakpoint and at each breakpoint from `sm` to `2xl`. Import it after `@import "tailwindcss"`. Without it, field widths on such a site break and show no error. A test keeps the file in sync with `FORM_FIELD_WIDTH_CLASSES`. `formFieldWidthSourceClasses()` returns the same list.
- **README: "Add it to a site with its own form components"** in the form builder section. It covers the field components, the frame, the width classes, rich text in `message` fields, and constants shared between a server frame and `'use client'` modules.

### Fixed

- **Validation messages read well for any label.** The "missing answer" message put the label after "Choose a" or "Enter your". Labels that are questions or plural nouns gave "Choose a tattoos." and "Enter your how did you find our shop?.". Now dropdowns and radio buttons say "Choose an option.", a question label gets "Please answer this question.", and a sentence gets "Please fill in this field.". Plain nouns keep "Enter your first name.". There is never a period after a "?".
- **The submissions hook uses the same messages as the site's form.** `formSubmissionConditions` refused an empty field with "Company is required.". It now sends the `formAnswerProblem` message after the label: "Company: Enter your company.", or "Have you worked here before? Choose an option." after a question.
- **A form's message fields have names in Layers.** Each one showed only "Message". Now a message shows the start of its rich text, for example "Message · Personal details", as other fields show their label.
- **An `@source inline(...)` line in `css.entry` no longer empties the generated CSS.** The builder's compile counted the inline classes as the entry's own utilities, so every page's generated CSS came out empty. The compile now ignores `@source inline` lines. The site's own Tailwind build still uses them.

## [0.6.8] - 2026-11-18

`payload-canvas` only.

### Fixed

- **Pages no longer break after a navigation with Next.js Cache Components.** With Cache Components, Next.js keeps recent pages mounted after a navigation, hidden inside React `<Activity>`, so Back is instant. The hidden page's `<style data-builder-css>` stayed in the document and still applied: its plain utilities (`flex-col`, `grid-cols-1`) undid the breakpoint utilities of the page on screen (`sm:flex-row`, `lg:grid-cols-3`). Columns went missing, buttons moved and photos overflowed their frames until a reload. `BuilderStyle` (and `RenderLayout` with `css`) now renders the tag through a small client component that sets `media="not all"` while its page is hidden and removes it when the page shows again. The server HTML is unchanged, so the CSS still applies before hydration.

## [0.6.7] - 2026-11-18

`payload-canvas` only.

### Changed

- **Photos in rich text load Payload's resized copies.** The `richText` and `field` blocks (and `renderRichText`) used Payload's default upload converter. It served the original file, often several MB, or a `<picture>` that showed a cropped size (a 16:9 `hero`) on some screen widths. A photo now renders as one `<img class="builder-richtext-image">` with a `srcset` of the copies that have the photo's own shape, `sizes`, `width` and `height` from the original, `loading="lazy"` and `decoding="async"`. The original joins the `srcset` only when it is light (not a PNG, 600 KB or less) and no copy is 1920 px wide. URLs get `?v=<id>-<updatedAt>`, so an edited photo never shows from an old cache. The alt text is the upload node's alt, then the media alt.
- An upload node that holds only an id (the media was not loaded) renders nothing. Files that are not images keep Payload's default link.

### Added

- **Round the corners of rich text photos from the site's CSS:** set `--builder-richtext-image-radius`, for example `.prose { --builder-richtext-image-radius: 0.75rem; }`. The default is no rounding. The default styles (`max-width: 100%`, `height: auto`) use `:where()`, so any rule of the site on `.builder-richtext-image` wins.

## [0.6.5] - 2026-11-16

`payload-canvas` only. `create-payload-canvas` stays at 0.6.4.

### Fixed

- **A Payload blocks field offers only the blocks it accepts, in the MCP tools too.** With one shared `blocks` list on several collections, the builder MCP tools (`listBlocks`, `getBlockSchema`, `listSections`, `insertSection`) used the whole list on every collection. An agent saw `hero` on a collection whose `layout` field does not accept it, and the insert failed on save. Now each tool uses the block types of that collection's field. `listBlocks` also returns `rootTypes`, the types the field allows at the top level. `listSections` leaves out sections the field cannot hold, and `insertSection` refuses them with the reason.
- **A block a field holds only inside other blocks is no longer offered at the top level.** Without the `root` option of `fromPayloadBlocks`, nested-only blocks (a heading inside a section's `content`) showed in the editor's library and root picker, and the save then failed. The builder now limits them to the blocks whose nested fields accept them. A live commit that puts one at the top level is refused as a placement error (409) before the storage check.
- **A document title with extra spaces no longer freezes the builder tab.** The top bar sets the browser tab title and sets it again whenever the head changes. The browser reads `document.title` back with whitespace collapsed and trimmed, so a title like `"Home "` never matched and the top bar set it in an endless loop. The tab stopped responding as soon as the builder opened. The title is now collapsed and trimmed the same way before the compare.

## [0.6.4] - 2026-11-15

Fixes from a check of the builder on a real site's Payload `blocks` field.

### Fixed

- **A save that changes nothing makes no draft.** The live session wrote a new draft version on every save, also when nothing changed (a value set to what it already was, or an edit undone before the save). After opening and saving, every page showed "Changed" and "Revert to published". Now the session reads the stored value inside the save and writes only when the layout would store something new. For a Payload blocks field, a missing key and a `null` one count as the same value, as Payload stores them. Real edits, and an undo back to an older value after a save, still save. The builder's JSON layout works the same way.
- **A missing `css` option no longer crashes with `TypeError: options.css.entry`.** `css.entry` stays required in every mode, also for a Payload blocks field: the canvas compiles Tailwind against it, and the editor reads its breakpoints and theme from it. Without it, `websiteBuilder()` now stops with a message that says what to pass. A `css.plugins` that is not an object is refused the same way.
- **An `@plugin` missing from `css.plugins` shows up at startup.** The plugin compiles the CSS entry once at startup (without delaying it) and logs an error that names every missing plugin and how to pass it. `/api/builder/canvas-css` and `/api/builder/style-tokens` answer with that message (status 500, also in the server log) instead of Payload's "Something went wrong", and the editor and canvas show it. An unreadable entry file is reported the same way.
- **`fromPayloadBlocks` warnings print once.** "custom admin Field not used" and the other default warnings repeated on every render, in the server log and the browser console, because Next.js loads the module once per bundle and again after each dev reload. Each message now prints once per server process and once per page load.

## [0.6.3] - 2026-11-14

### Added

- **Phone video** on the `video` block: `phoneVideo` (an upload) or `phoneUrl` (a video file link). Screens up to 767 px wide load this smaller copy instead of the main file, through `<source media="(max-width: 767px)">`. A YouTube or Vimeo link does not count. Videos without one keep their `src` attribute.

## [0.6.2] - 2026-11-12

### Added

- **Admin search in the starter:** a Search button in the admin header, and Ctrl+K (Cmd+K on a Mac) on every admin screen. It finds pages and settings, documents in every collection by their title and `admin.listSearchableFields`, and "New" actions. Recent picks show before you type. The documents come from `GET /api/admin-search`, which reads each collection with the user's own access. It is a new scaffolder feature: `--no-search` leaves it out. The users list search now also finds users by name.

## [0.6.1] - 2026-11-12

The `video` block can now replace a site's own background-video block (a muted, looping video behind a hero). Stored videos keep their behaviour: the new props are off by default.

### Fixed

- **Video autoplay respects reduced motion.** A `<video>` no longer gets the `autoplay` attribute. On the site a small client component starts it after mount, only when the visitor does not ask for less motion (`prefers-reduced-motion: reduce`); otherwise it shows the poster and stays paused. A change of that setting plays or pauses it. The script loads only on pages with an autoplaying video.
- **No autoplay on the canvas.** In the editor and in section thumbnails an autoplaying video stays paused on its poster, and a YouTube or Vimeo embed gets no `autoplay=1`.
- **The poster's focal point** sets `object-position` on the video, with the image block's rule (Payload's default 50/50 leaves the crop to the classes).

### Added

- **Video `priority` (Load first):** `preload="auto"`, and the poster preloads with `fetchpriority="high"` (React `preload()`); an embed loads eagerly. A video never gets it from `priorityImages`: a `priority` field with `custom.builderAutoPriority: false` does not count there.
- **Video `decorative` (Decorative):** for a background video. `aria-hidden="true"`, `tabindex="-1"`, and no controls (also for YouTube and Vimeo).
- The video block's AI description explains the background-video setup.

## [0.6.0] - 2026-11-11

### Upgrade notes

Read these before you move a site from 0.5.x.

- **Migrations for production:** the form builder, form emails, spam protection, submission read state (`readAt`, `sourceUrl`), the `source` group on forms (forms on pages) and the starter's new collections (`not-found-log`, `reference-index`, `form-files`, workflows) add tables and columns, and the starter drops Payload folders from Media. Run `pnpm payload migrate:create` and deploy the migration. Local dev with `push: true` needs nothing.
- **`formFileUploads` needs `collection`.** There is no default any more. Point it at a private upload collection: read access for signed-in users only, `upload.staticDir` outside `public/`. The starter's `FormFiles` (`form-files`, files in `uploads/form-files`, every file downloads with `nosniff`) is an example. A public collection such as Media publishes every file visitors send.
- **Starter in Docker:** mount a volume at `apps/starter/uploads`, next to the one for `public/media`, so files sent with forms survive a new container. The Dockerfile and `docker-compose.yml` declare it.
- **Rate limit behind a proxy:** `formSpamProtection` trusts no IP header unless you set `trustedIpHeader` (for example `'x-forwarded-for'` behind one reverse proxy). Without it the rate limit does not apply.
- **Form field widths:** the width picker and `formFieldWidth`, `FORM_FIELD_WIDTHS` and `WIDTH_PICKER_MARKER` are gone. Stored widths keep their look (see Changed).

### Added

- **Forms on pages:** build a form right on a page, like in Webflow. `formBlocks()` in `payload-canvas/forms` gives a **Form** block (the `<form>`, with form-wide parts for labels, inputs, help texts, errors and the button) and a **Submit button** block; the plugin adds one block per field type of the forms collection, which go only inside a Form block, at any depth. **Build here** mode: the blocks inside are the form, and publishing the page writes them to a document of the Forms collection (found again by a hidden `source` group, so copies and duplicates get their own form). **Use a saved form** mode shows a form of the collection, with **Edit form** and **Move into this page** (`POST {live}/:collection/:id/form-claim`). A new Form block starts as a contact form (Name, Email, Message, Submit). Field names are unique per Form block; renaming a field of a form with submissions warns. A new submission to a form whose page block is gone, or whose page is unpublished or deleted, is refused with 410. MCP tools and the assistant use the same blocks. The `source` group needs a migration in production.
- **Forms without JavaScript:** the starter's form is a real `<form method="post" action="/forms/submit">`. The route builds the same submission (`noScriptSubmission`) and runs every submissions hook as the visitor, then redirects back with the result (`?form-result=…`), which a dynamic `form-result` route renders, so pages stay static.
- **Core placement rules** (generic, used by forms on pages): `BlockDefinition.ancestors` (a block goes only inside these, at any depth; checked on drop and by `validateLayout`), `uniqueScope` for unique props (`uniquePropValuesAt`, `uniquePropClashes`), `starter` content for a new block (`newBlockOf`) and `PartDefinition.inherits` (a part uses an ancestor's part classes until it has its own; `partClassNameOf`).
- **Form field settings, Gravity Forms style:** label visibility (`hidden` keeps the label for screen readers), placeholder, default value for email, country and state, and a radio **Display** (`list`, `inline`, `buttons`, `cards`, real radio inputs underneath). File fields take several files (**Allow several files**, **Most files**, default 5, at most 20); the starter shows a drop zone with the chosen files. File fields never take HTML, SVG, scripts or XML, and check the file's ending and MIME type together (`fileTypeAllowed`).
- **Webflow-style Layers:** adding a block or section from **Blocks** or **Sections** opens **Layers** with the new block selected, and a drag from Blocks or Sections can drop into the Layers tree.
- **Starter: example form submissions:** `pnpm seed:submissions` adds submissions with answers, read state and an example file.
- **Starter: preview images in the Add widget drawer** for every dashboard widget, in light and dark. `pnpm previews:widgets` captures them again.
- **Starter: private Form files collection** (`form-files`, Forms group): files visitors send with forms, readable by signed-in users only, stored in `uploads/form-files`.
- **`BlockDefinition.upgrade(block)`:** turns a block stored in an older shape into the current one when the builder opens a layout (editor, MCP tools). `upgradeLayout(layout, blocks)` in `payload-canvas/core` runs it on a whole layout.

- **Slot hints for editors:** a slot definition can set `description` (shown inside the empty slot on the canvas, and in MCP), `itemLabel` (Layers names unnamed direct children "Slide 1", "Slide 2", …) and `newBlock` (the block the "+" picker offers first in that slot). The carousel's Slides slot uses all three: "Each block here is one slide", and a Stack named "Slide".
- **Open a comment thread from a URL:** `/admin/builder/pages/12?comment=34` opens the builder in comment mode with that thread open and its block selected. `builderViewPath(admin, collection, id, { comment })` builds the URL; `COMMENT_PARAM` is the parameter name.
- **`fieldReferences(fields, data)`** in `payload-canvas/core`: every document one document's data points at, read along its Payload field config (uploads, relationships, rich text, `{ relationTo, value }` pairs in JSON). **`layoutReferences(config, slug, doc)`**: every document a builder document's stored layout points at, also documents deleted since.
- **Starter dashboard widgets:**
  - **Open comments:** unresolved comment threads, newest first, with author, page, reply count and time. A row opens the page in the builder with the thread open.
  - **Unused media:** files that no page, post, template, section, other document or global uses, with thumbnails.
  - **Broken links:** the 404 paths with the most hits, each with **Create redirect** (opens a new redirect with "From" filled in), and links in builder layouts to deleted or unpublished documents.
- **Starter: media gallery.** Media is a grid of thumbnails with a lightbox, drag-and-drop upload and bulk select, also in upload pickers ([`payload-media-gallery`](https://www.npmjs.com/package/payload-media-gallery) 0.3). Scaffolder feature `gallery`, on by default (`--no-gallery`).
- **Starter: workflows.** A visual workflow builder (Automation → Workflows) and a Run tab that draws every job as a graph ([`payload-workflows`](https://www.npmjs.com/package/payload-workflows) 0.1.3). Workflows start manually, on a schedule, or when a page, post or form submission changes. Five starter tasks in `src/jobs/tasks.ts`: send email, create document, update document, call webhook, revalidate page path (through the new `POST /api/revalidate-path`, because jobs that run on a timer cannot clear Next's cache directly). Scaffolder feature `workflows`, on by default (`--no-workflows`). Needs a migration in production.
- **Starter: Google reviews**, off by default: `create-payload-canvas --reviews` adds [`payload-google-reviews`](https://www.npmjs.com/package/payload-google-reviews) 0.4 (Content → Reviews, Settings → Review Settings, a weekly sync) with the optional scraper, and documents the setup in the project's README.
- **Starter README** (`apps/starter/README.md`): commands, plugins, background jobs, the workflow tasks and the reviews setup. Generated projects get the parts for their features.
- **create-payload-canvas:** every feature has a `--<feature>` and a `--no-<feature>` flag, and a feature can be off by default. A feature that is off also loses its npm packages and their import map lines. After the install the CLI runs `generate:types`.
- **Array row labels:** `rowLabel(row, fields, index, singular?)` in `payload-canvas/core` names an array row by its content: a field named label, title, name, heading, question, text, value, url, … (also inside groups), else the first text field. Option rows read "Sales team (sales)" when label and value differ, key-value rows "email: ada@example.com". A row without text is "Item 1". **`ArrayRowLabel`** (`payload-canvas/client#ArrayRowLabel`) is the same rule as a Payload RowLabel component.
- **Starter: list cells by field type** (`listCells()`, `src/admin/list/`): every collection's list shows a check mark for checkboxes, option labels as chips for selects and radios, short dates ("Nov 9, 2026, 5:53 PM"), "3 links" for arrays and blocks (with the block names), a JSON summary ("6 blocks · version: 1"), a rich text excerpt, and chips for text and number lists. Empty values show a quiet dash instead of "<No Label>". Fields with their own Cell keep it.
- **Starter: array rows named by their content** in every collection, global and block (`rowLabels()`, `src/admin/fields/`), with `ArrayRowLabel`. Arrays with their own RowLabel keep it.
- **Starter: reference index** (`referenceIndex()`, `src/admin/references/`): a hidden `reference-index` collection with one row for each document that points at another (published version, latest version, layout links), kept current by `afterChange` and `afterDelete` hooks on every collection and global. The site builds it once in the background on the first start; `pnpm references:rebuild` builds it again (18 s for 8,000 documents). Each upload collection gets a hidden `indexedUses` join field. Needs a migration in production (`pnpm payload migrate:create`).
- **Starter: the "Unused media" page** at `/admin/unused-media` ("View all" in the widget): every file nothing uses, 50 a page.
- **Starter 404 log:** the new `not-found-log` collection (Site group, admins only) counts each missing path the site serves, with the last time and referrer. It writes after the response is sent, skips prefetches and paths only bots ask for (`/wp-admin`, `.php`, dot files). Needs a migration in production (`pnpm payload migrate:create`).
- **Form builder** for the forms of `@payloadcms/plugin-form-builder`: `websiteBuilder({ forms: true })`. A form opens in the full-screen builder: its fields in Layers (drag to reorder, add from the Blocks tab, duplicate, delete), a live preview rendered by the app's own form component (a click selects a field), the field's settings with Payload's inputs on the right, and the form's settings (title, submit button, confirmation, redirect, emails) when no field is selected. Undo, redo and live saves as for pages. The form's `fields` stay its own Payload blocks field: no copy, no migration. Each form gets a **Builder** tab.
- **Display conditions for form fields** (`payload-canvas/forms`): `withFormConditions(block)` adds "Show when all / any rules match" with rules *field equals / does not equal / contains / is empty / is not empty value*. `hiddenFormFields(fields, values)` for the site's renderer; `formSubmissionConditions()` (submissions `beforeValidate` hook) drops the answers of hidden fields and refuses a shown required field left empty. The starter's form shows and hides fields live.
- **Form field inspector on tabs:** a form field's settings sit on **Field**, **Validation** and **Conditions**. Generic: any block field config with a Payload `tabs` field of several tabs now shows a tab strip in the inspector, and the tab stays chosen from block to block.
- **Form settings in sections:** with no field selected, the form's settings fold into **General**, **After submit** and **Mail**. Every other top-level group field of the forms collection gets a section of its own. Generic: `regions[].sections: [{ label, fields }]` for panel regions.
- **Form emails, Contact Form 7 style:** `withFormEmailFields` (for `formOverrides.fields`) gives each email To, From name, From email, Reply-To, CC, BCC, Subject and a rich text or custom HTML body. Several emails per form, such as a notification and an auto-reply to `{{email}}`. Merge tags `{{name}}`, `{{*}}` (every answer as a table), `{{formTitle}}`, `{{formSubmissionID}}` in every line and the body, with an **Insert field** menu in the builder. `formEmails()` is the plugin's `beforeEmail`; answers are escaped and address lines keep only valid addresses. New columns `fromName`, `bodyType`, `html` (production needs a migration).
- **More form field types** (`moreFormFields` in `payload-canvas/forms`): phone, web address, hidden field, consent (a box with rich text, so it can link to the privacy policy) and file upload (types and size limit). Radio buttons and date from the plugin now have library labels too. `formAnswerProblem` checks answers on the site and on the server (`formSubmissionConditions` now also refuses wrong formats). `formFileUploads({ collection })` stores the files in an upload collection you name (keep it private, see Upgrade notes) and links them on the submission's `attachments`; `formFileUploadsCleanup()` removes them again when the submission fails.
- `collections[slug].sections: false`: no Sections tab and no "Save as section…". The form builder sets it.
- Starter: the contact form offers every new field type, sends files as multipart data, shows the server's messages when it refuses a submission, and writes whole emails to the console in development without SMTP.
- **AI agents edit forms.** `builderMcpTools({ forms: true })` adds `listForms`, `getForm`, `createForm`, `editFormFields` (add, update, move, remove fields, set display conditions; by field name or id) and `updateFormSettings` (title, submit button, confirmation, redirect, emails, spam protection). Field changes reach an open form builder live; rich text is read and written as plain text. The editor's AI assistant edits form fields in the form builder too, with its own prompt and suggestions. `formFieldOps`, `formFieldsOf` and `formFieldTypes` in `payload-canvas/forms` hold the shared logic.
- **Spam protection for forms:** `spamProtectionField()` (a "Spam protection" group per form: honeypot on by default, minimum fill time 3 s, optional Cloudflare Turnstile with `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`, rate limit per IP, 5 per 10 minutes) and `formSpamProtection()` (submissions `beforeValidate` hook). A blocked submission is logged, refused with one generic message and not stored. The starter's form sends the checks' values and shows the Turnstile widget when a form uses it.
- **Form submissions admin:** `formSubmissionsAdmin()` gives the submissions list the sender, the start of the message, the form, a "New" badge until opened and the date, and the detail view a table of question labels and answers, file thumbnails, the date and source page, "Reply by email" and the raw data in a collapsed group. Opening a submission sets `readAt`; `sourceUrl` stores the page it came from. `submissionSummary` and `submissionAnswers` in `payload-canvas/forms`; the starter's Form messages widget uses them and shows the New badge. The new fields need a migration in production (`pnpm payload migrate:create`).
- Regions with `panel: true`: the right panel edits the region's fields itself and shows them when no block is selected.
- `<LayoutOutlet className>`: a page frame can style the layout's box (for example a wrapping flex row).

### Changed

- **Form field width is classes.** The width buttons and the Appearance tab are gone: a field's width is set in the Styles panel like any block's, and fields sit side by side through the form's layout. Label visibility and radio display moved to the Field tab. A stored `width` becomes the same classes when the builder opens the form (`withWidthClass`), and the next save clears it; until then the site draws it with those classes (`withStoredWidth`), so no form changes its look. `formFieldWidth`, `FORM_FIELD_WIDTHS` and `WIDTH_PICKER_MARKER` are gone; `formFieldWidthClass` and `FORM_FIELD_WIDTH_CLASSES` give the classes. MCP and the assistant set the width with `className` and get an error for `width`.

- **Editor top bar:** Preview, Page settings and Preview as client are icon buttons with a tooltip and an `aria-label` at every width. Publish keeps its label.
- **Components look like components:** on the canvas and in Layers a live saved section copy (`sectionRef`) uses its own colour (purple) for hover, selection, its name tag, action bar and Layers row, and its content is no longer faded. The colour is the `--be-component` CSS variable (with `--be-component-solid` and `--be-component-text`).
- **The image "Replace" chip** sits inside the image's top right corner with a small inset. It was pushed 28 px down on purpose to clear a name tag drawn inside the image, so it looked out of place whenever the tag sat above the block, and it fell off small images. Small images now get the chip above them; when the selected block's action bar sits in the same corner, the chip goes under it. Images cut off by a carousel or card use their visible part.
- **Starter Components page:** the carousel's slides are Stacks named "Slide 1" … "Slide 4" (was an unnamed "article"). Run `pnpm seed:demo` to get it.
- **Starter: no Payload folders in Media.** `folders: true` and the Folder column are gone: the gallery replaces the list, and Payload 4 changes folders. `pnpm dev` drops the folder tables (Drizzle may ask once whether `enum_workflows_trigger_kind` is new or renamed from the folders enum: answer "create"). Production needs a migration.
- **Starter: `payload-mcp-toolkit` 0.11** (from 0.9). No config changes: 0.11 fixes `next build` failing on its startup check and ships plain Node ESM.
- **Starter jobs:** `jobs.shouldAutoRun` skips the job runner during `next build`.
- **Starter dashboard:** the default layout no longer has "Waiting to publish". Add it back with "Edit dashboard".
- **Starter dashboard: fast "Unused media" and "Broken links".** They read every page, post and file on each load. Now each is one query on the reference index. With 5,000 pages and 3,000 files the dashboard loaded in 101 to 136 s; now in about 0.5 s.
- **Builder inspector:** array rows use `rowLabel`, so a dropdown option reads "New website (website)" and an empty row "Item 1" (was "Item 01").
- **Starter: a branded admin.** The login page shows the site's mark and name (the Site name from Site Settings) and a welcome line in a centred card; the forgot and reset password pages use the same card. The header shows the mark instead of Payload's. Change the brand in `src/admin/brand/` (`brand.ts`, `Mark.tsx`). Part of the "Admin look" feature (`--no-look` leaves it out).
- **Starter: tidier list views.** The Status column is a coloured badge (Draft, Published, Changed) in every collection with drafts, the plugin's Templates and Classes too (`src/admin/list/`). Posts show the featured image as a thumbnail. Every collection has chosen columns, and Redirects use the From field as their title. Rows line up on their middle line. Users show their email as the title, so pickers never show a bare ID.
- The canvas uses the definitions the admin sends for block types that the app's `blocks` list lacks.
- Live commits to a Payload blocks field check against that field's own block types.
- The starter's form renders through `FormParts.tsx` (one field, the submit button), shared by the site and the builder preview, and now shows each field's placeholder. Its form posts only shown fields.
- **Starter 404 log** keeps at most 2,000 entries: at the limit it drops the 100 least-hit ones first.
- **Form submissions list:** the "New" badge has the size and dot of the status badges.
- **Form settings sections** in the builder sit flush, with one border between them, also in the Form block's settings. Layers names form fields by their label.
- **Starter:** `payload-media-gallery` 0.3.1 (one bulk upload drawer) and `payload-workflows` 0.1.4 (a workflow's trigger defaults to "Manual").
- Duplicating a Stack or Grid inside a form gives the fields in it free names.

## [0.5.2] - 2026-11-08

### Fixed

- Opening a document's edit URL with a full page load (a typed or pasted URL, a new tab, a reload) with `editor.openInBuilder` on no longer locks the admin in a render loop in development. The console logged "Maximum update depth exceeded" many times, the CPU stayed busy, and the loop went on after leaving the builder. The cause: the edit view opened the builder with a client navigation while the page was still starting. With React Strict Mode, Payload's `CloseModalOnRouteChange` closes all modals once at idle priority on mount. The navigation kept React busy, and the second close at the route change then made every render create a new `modalState`. The effects that read it set state again, so the idle close never ran. Now an edit view that is the page the browser loaded opens the builder with a full page load (`window.location.replace`). An edit view that Next's router opened still opens it with a client navigation. Production builds were not affected.

## [0.5.1] - 2026-11-08

### Fixed

- `prepareBlocks` and `listCollectionsOf` are exported from `payload-canvas/blocks` again, with the same signatures as in 0.4.0. 0.5.0 dropped them by mistake and did not list it in the upgrade notes, so `import { prepareBlocks } from 'payload-canvas/blocks'` failed. A new test checks the entry's documented exports. `defaultBlocks({ listCollections })` stays the simplest way for a list built with `defaultBlocks`.

## [0.5.0] - 2026-11-08

### Upgrade notes

Before 1.0 a minor version can break the API. 0.5.0 does: it cleans up the built-in blocks and the stored layout format. Read these before you move a site from 0.4.x.

- **New collections and fields need a migration:** `builder-classes` (editable classes), `builder-comments` (comments; `comments: false` turns it off), the AI settings global, the Theme global's `variables`, and the templates' `priority`. Run `pnpm payload migrate:create` for production.
- **Breaking: removed built-ins.** `lightbox` (use `popup`: a small image in the trigger, the large one in the content) and `mediaBackdrop` (use a stack with an image block and position classes). Their components and helpers are gone too: `Lightbox`, `MediaBackdrop`, `BackdropVideo`, `mediaBackdropComponent`, `LIGHTBOX_*`, `MEDIA_BACKDROP_*`, and the `builtinBlocks` options `mediaCollection` and `sectionsCollection` and the `builtinComponents` option `mediaUrl`. Stored blocks of these types render nothing on the site, and a layout that holds one cannot be saved until an editor deletes them.
- **Breaking: `sectionRef` is no longer a built-in.** The plugin adds the live saved section block itself when saved sections are on. Remove `'sectionRef'` from `builtinBlocks({ include })`.
- **Breaking: button icons and class props.** `defaultBlocks({ icons })`, `buttonComponent` and text props with `admin.custom.builderClasses` (`classFields`) are gone. For a button with an icon, put a text block and an icon block in a link block. For classes on inner elements, use `BlockDefinition.parts`.
- **Breaking: stored layout format.** `block.slotClassName` is now `block.partClassName`, and the `$visible` binding is now `block.visibility` (condition rows). Old values are not read.
- **Breaking:** `lexicalHeadings` is gone; use `richTextHeadings(value)` from `payload-canvas/core`. `slotAttributes` is now `partAttributes` (`slotAttributes` still works, deprecated).

### Added

- **Comments on the canvas**, like Figma and Webflow comments. Press **C** (or the speech bubble in the top bar) for comment mode, click a block to place a pin and write a comment. Threads have replies, resolve and reopen, and edit and delete for their author. Pins follow their block through scrolling, layout changes and zoom. The comments panel lists open threads first, then resolved ones, with a filter; a click selects the block and scrolls to it. Threads on a deleted block stay, marked "Block deleted". The top bar button shows the number of open threads. Other editors see changes at once (a `comments` event on the live channel). Stored in the new `builder-comments` collection, never in the layout: no effect on undo, saves or publishing. On by default; `comments: false` turns it off. People who may change a page may comment on it; only authors edit or delete their comments. Mentions and email notifications are not included yet.
- **Class manager**: **Manage classes…** in the Styles panel's Classes menu lists every shared class with search, a usage count and the pages that use it (links open them in the builder). Each row has Rename, Duplicate and Delete. **Remove unused classes** deletes every class no draft, open session or published page uses (`POST /api/builder/classes/remove-unused`, `unusedClasses`, `removeUnusedClasses`). Rename and delete change open builder sessions without losing their unsaved edits.
- **Design variables** in the Theme global: named colors, sizes and fonts (`bg-brand`, `p-gutter`, `font-display`), each with an optional dark-mode value under the `.dark` class. `ThemeStyle` writes them as CSS variables; both Tailwind compiles register them, so they work in blocks, editable classes and on the canvas. The Styles panel lists them first in the color picker and the size suggestions. Renaming or deleting a variable in use shows a warning with the pages and classes that use it. The AI assistant, the MCP `listBlocks` tool and `GET /api/builder/style-tokens` list the variables.
- **Components with properties**, like Webflow's components. In a saved section, the ◆ button next to a text, rich text, image or link field makes it a property; the **Visible** row makes one that shows or hides a block. Components show in the library under **Saved** with a ◆ mark and go in as copies that stay in sync (`sectionRef`). Each copy sets its own values in the inspector; empty ones show the component's content. **Edit component** opens the component, and the inspector says how many places use it. **Detach section** keeps the copy's values. Properties are `$component.<name>` bindings in the section, so no schema change; copies store `props.values`. Components inside components work up to 5 levels; a component that would contain itself is refused. MCP and the assistant: `listSections` lists properties, `insertSection` takes `values` and `linked`. Core: `componentProperties`, `applyComponentValues`, `checkComponentValues`. `GET {api}/builder-sections/:id/used-in` counts the places that use a saved section.
- **Content mode for clients**, like Webflow's Editor: `websiteBuilder({ editor: { canEditDesign: ({ req, user }) => boolean } })`. Users for whom it returns false change text, images and links only; the editor hides adding, moving and deleting blocks, styles, motion, classes, variants, visibility, bindings and regions, and shows **Content mode** in the top bar. Designers get **Preview as client**. Props count as content by field type; `admin.custom.builderContent` overrides it. **Editors can add, remove and reorder its items** (`block.editableItems`) lets clients duplicate, delete and reorder a list's items. The live session, the save hook, the MCP tools and the AI assistant refuse design changes with a 403 (`core/contentMode.ts`); the editable classes collection and the theme global refuse writes from them. The starter adds a user **Role** (Admin, Editor).
- **Editable classes**, like Webflow's class system. Editable classes are stored in the `builder-classes` collection (drafts, versions, autosave; `classes: false` turns it off). Pick a class chip in the Styles panel and every control edits the class instead of the block, so one change restyles every block that uses it; a banner shows how many blocks and pages that is. Each class has Tailwind `styles` (with breakpoints and states) and optional custom CSS. Import the site's code `@utility` classes in one click, or make a class from a block's current styles. Rename and delete update or protect every layout that uses the class. Published classes compile into one hashed stylesheet served with immutable caching (`<ClassesStyle>` from `payload-canvas/react/server`). MCP tools `listClasses`, `getClass`, `upsertClass` and `deleteClass`.
- **New built-in blocks**, opt-in through `builtinBlocks({ include })` and `builtinComponents({ labels })`. The interactive ones load their JavaScript only on pages that render them:
  - **Popup** (`popup`): a button (the `trigger` slot) that opens the `content` slot in a native modal `<dialog>`. Parts `panel` and `close`. With `anchor`, links to `#<anchor>` on the page open it too. For a photo that opens large, put a small image in the trigger and the large one in the content.
  - **Tabs** (`tabs` with `tab` children): WAI-ARIA tabs with arrow keys, Home and End. Parts `list`, `tab` and `panel`; the open tab has `aria-selected="true"`, so `aria-selected:` classes style it. A new tabs block starts with 2 tabs.
  - **Carousel** (`carousel`), on [Embla Carousel](https://www.embla-carousel.com/): swipe, drag, arrows (optional `previous`/`next` slots for their content), dots, arrow keys, `loop`, `align` (**Slide position**: start or center), `fade` mode and autoplay with a pause button. Autoplay pauses on hover and focus and never runs with reduced motion. One dot per stop, so fewer dots than slides when several slides show at once. Set the slide width on each slide, for example `basis-full md:basis-1/2`.
  - **Marquee** (`marquee`): a row of logos or words that scrolls without end, in CSS only (a server component). `speed` (slow, normal, fast), `direction` and `pauseOnHover`. It stands still with reduced motion and on the canvas.
  - **Previous / next** (`adjacentLinks`): a `<nav>` with a `previous` and a `next` slot. Each holds one collection list whose `where` uses `$page.publishedAt` to find the document before or after the page. A side without a document renders nothing on the site.
  - **Embed** (`embed`): custom HTML. `mode`: `inline` (default) puts the HTML in the page and runs its scripts; `isolated` shows it in a sandboxed frame. `title` names the frame for screen readers. The code is at most 50,000 characters (`maxLength`). The canvas never runs the code: it shows it in a frame with scripts off, or a "Custom code" box. Off unless you pass `builtinBlocks({ embed: {} })` or include `'embed'`. `embed: { canEdit }` (a Payload field access function) limits who may change the code and the mode; by default everyone who may edit the document can.
  - **Saved section** (`sectionRef`): shows a saved section's current blocks live, with **Detach section** in the block menu. The plugin adds it when saved sections are on.
- **`BlockDefinition.description`**: one short plain sentence for editors. The block library shows it as the tooltip. The default blocks have one.
- **Canvas interaction API** in `payload-canvas/react`, for interactive blocks of your own: `useCanvasReveal(ref, onReveal)`, `REVEAL_EVENT` (`'builder:reveal'`) and `CANVAS_CONTROL_ATTRIBUTE` (`'data-builder-control'`). When an editor selects a block, the canvas opens the closed `<details>` around it, sends the reveal event from its element, and then scrolls to it. A click on an element with `data-builder-control` works as on the site and selects nothing.
- **`websiteBuilder({ editor: { openInBuilder: true } })`**: opening a saved document goes straight to the builder. The form stays for new documents, drawers, users who cannot save, trashed documents and `?form=1`. Run `pnpm generate:importmap` after you turn it on.
- A slot's `min` sets how many children a new block starts with (`starterSlots`).
- **Visibility conditions** on any block (`block.visibility`: `{ match?: 'any', conditions: [{ field, operator, value? | valueField?, count? }] }`, with `{ all: [...] }` groups). Edited as condition rows in the inspector's Content tab. A hidden block renders nothing on the site and shows dimmed on the canvas; lists inside it do not query.
- **Condition rows** for every query in the editor (collection list `where`, visibility, template conditions): field, operator and value in plain words ("is", "is any of", "has at least … items"), typed inputs (a select's options, dates, numbers, Payload's relationship picker), "or" groups, and value sources: a fixed value, a relative date (`$now-30d`), a URL parameter (`$query.<param>`) or a field of the page (`$page.<path>`). **Edit as JSON** keeps anything the rows cannot show.
- **Template conditions and priority:** a template can match documents by a condition (edited as rows) and has a `priority`. Order: the document's own template, then the matching template with the highest priority (equal: the older one), then the default template. No extra query when no template has conditions.
- **Parts:** `BlockDefinition.parts` names inner elements that take their own classes (carousel arrows and dots, menu links and dropdowns, the collection list's pager). Slots with `styles: true` are parts too. The Styles tab's **Style target** select lists them; classes are stored in `block.partClassName`.
- **Drop outlines:** while you drag, a faint dashed outline marks every slot that can take the block. Turn them off in the drag menu, or set the default with `editor.dropOutlines`.
- **AI settings:** a global where admins paste API keys for the assistant and image generation. Keys are encrypted with the Payload secret, never returned by the API, and win over the keys in code or env. `ai.settings: false` turns it off.
- **`useCanvasMode()`** in `payload-canvas/react`: `'site'`, `'canvas'` or `'thumbnail'`, so a heavy block (WebGL, video) can pause in the editor or show a still image in thumbnails. Server-rendered canvas blocks get `canvasMode`.
- `RenderLayout` `linkComponent` (pass `next/link` for client navigation and prefetch) and `priorityImages` (the first image of the first section loads first by default). `lazyBlock` for your own lazily loaded blocks.
- **`addClassName` and `removeClassName` on `update` operations:** space-separated classes to add or remove, so an agent no longer copies the whole class list. `className` still replaces the list. Undo restores the exact old string. The MCP tools and the in-editor assistant take them.
- **MCP results say more:** `applyOperations` returns `changes` (id, type, changed keys, and the new class list after class changes) and only the warnings of the blocks it touched, plus a count of the others. `insertSection` returns `needsContent`: blocks whose image, form or other upload or relationship is still empty, with a hint that points to `generateImage`, `uploadMedia` and `findDocument`. `upsertClass` without `publish` and `deleteClass` list the published pages that still show the old version (`publishedPagesWithOldVersion`).
- **"no-effect" warnings:** `visibility` and `bindings` on a normal page (outside templates and list or repeat items) do nothing. `applyOperations`, `insertSection` and `validateLayout` now warn about them instead of staying silent. New `LayoutErrorCode` `no-effect`, never blocking.
- **Starter admin** (`apps/starter/src/admin/`), plain code in the starter, not in the plugin:
  - **Sidebar:** a Dashboard link, then the collections and globals in groups (Site, Content, Design, Settings) with an icon each. Groups and icons are in `src/admin/nav/config.ts`. Collapse, the mobile menu, logout and the plugins' nav slots work as in Payload's sidebar.
  - **Admin look:** a neutral gray palette in light and dark mode, rounder corners, list views with hairline rows, quieter inputs and labels. It only sets Payload's CSS variables and a few rules in Payload's CSS layer, so the builder editor follows along.
  - **Dashboard widgets** on Payload's modular dashboard: Quick actions (edit the home page in the builder, new page, new post, upload media, view site), Recent edits, Waiting to publish, Form messages, Site checks (pages and posts without an SEO title or description, images without alt text; each count opens the filtered list), Scheduled (publish and unpublish jobs) and Analytics (Plausible or Umami, on the dashboard only when its variables are set in `.env`). Each user can still move, resize, add and remove widgets with **Edit dashboard**.
- **`create-payload-canvas` feature choices:** the CLI asks which starter features to keep (admin look, sidebar, dashboard widgets, demo content, AI assistant), or takes `--no-look`, `--no-nav`, `--no-dashboard`, `--no-demo` and `--no-ai`. It deletes the left-out files and removes their marked lines (`@feature:<id>` … `@end:<id>`) from the config, the admin CSS, `.env.example` and the import map. `--yes` keeps everything. `pnpm check:features` type-checks the starter with every mix of features.

### Changed

- **Popup on the canvas**: an open popup now shows as on the site, centred over the page with its backdrop, instead of in place under its trigger. It stays editable: hover, selection and the "+" reach only the blocks in the box. Escape, a click on the backdrop and selecting a block outside it close it. The canvas measurement has `layers` for this, and `deepestBlockAt`, `canvasDropTarget` and the insert spots use `reachableAt`.
- **Softer motion in the built-ins**: the panel of a new tabs block fades in (150 ms, `starting:opacity-0` on the `panel` part), a new popup's box fades and grows in (150 ms), and a disclosure's content now fades as it opens, in 200 ms instead of 300 ms. None of it runs with reduced motion. A page's site CSS gets the disclosure fade at its next save.
- The inspector opens on the **Styles** tab and remembers the tab you chose. A block that was just added opens on its content.
- **Inspector text.** Field help is shorter; the technical syntax moved to the AI text. The inspector shows a field's `admin.placeholder`. The tag selects of stack, heading and repeat are named **Tag** and list plain tag names (stored values do not change).
- **Collection list inspector.** **Sort** is a field select with a direction ("Newest first", "A to Z") and **Random order**. **Related to this page** is one select instead of the `filterField` text and the `filterBy` select. The fields show under the headings Filter, Sort and count, and Pages. The stored props do not change. New field markers for your own blocks: `admin.custom.builderSort`, `builderRelated` and `builderHeading`.
- **Visibility** is now **Show only when**. Its field is a select of the fields of the block's document (or the collection's fields from the Payload config).
- **Styles tab: one Classes field.** Editable classes are solid chips: click one to edit that class. Other classes that no control shows are quiet monospace chips. An input with suggestions adds classes. The "⋯" menu has **New class from these styles…**, **Import from the site's CSS** and **Edit as text**. The separate "Other classes" section is gone. A line says what the controls edit: "Editing this block at …" or "Editing .card at …".
- **Hide on the site** moved to the inspector's **Advanced** tab as **Hide at all screen sizes**. To hide a block at some sizes only, use Styles → Layout → Display → Hidden at a breakpoint.
- **Accordions and disclosures on the canvas** start open or closed as on the site. A click on a title opens or closes the item, a double-click edits the title, and selecting a block inside opens it.
- **The "+" between blocks** does not show next to blocks that are smaller than 48 px along the list and 160 px across (at 100 % zoom), and never covers more than 20 % of a block; it moves to the parent instead. It also hides over canvas controls. Block outlines are clipped to containers that hide their overflow (a carousel's viewport).
- The condition rows, array rows and URL filter rows share one quiet **Add** button style.
- The layout field on the edit form shows "N sections · M blocks", an **Open builder** button and the section list. The builder's menu item **Open in edit view** is now **All fields**.
- `create-payload-canvas` runs the starter's `seed:classes` when it does not seed the demo, so the library sections have their classes.
- Interactive blocks load their JavaScript only on pages that render them, and client components no longer ship block definitions or AI text.
- `slotAttributes` is now `partAttributes` (`slotAttributes` still works, deprecated).
- New projects created by `create-payload-canvas` install `payload-canvas` `^0.5.0`.
- **Smaller MCP tool list:** the builder tools' descriptions in `tools/list` shrank from 43 KB to 27 KB (the whole list in the starter: 60 KB to 44 KB). The layout guide is now in the `listBlocks` result (`guide`) instead of in the `listBlocks` and `applyOperations` descriptions, the bindings guide in the `getBindingSources` result, and the classes guide in the `listClasses` result. `visibility` in the tool schemas is a loose object; the operations still check it and return the exact error.
- The MCP `collection` argument may be left out when it has one possible value: the class tools, `generateImage`, `listTemplates`, and every builder tool when there is one builder collection.

### Removed

- **Breaking:** the default blocks `spacer` and `quote`. Use gap and padding classes instead of a spacer. Use the rich text quote format, or a `stack` with `as: 'figure'`, instead of a quote. Stored `spacer` and `quote` blocks render nothing on the site, and the canvas shows "Unknown block: spacer". A layout that still holds one fails validation, so it cannot be saved until an editor deletes those blocks.

### Fixed

- New projects from `create-payload-canvas` now get `scripts/lib/classes.ts`, so `seed:demo` and `seed:classes` work there. The CLI left out all of `scripts/lib` before.
- `pnpm build` of `payload-canvas` no longer stops at a code example in a comment (`lazyBlock`) that looked like a relative import.
- In a narrow builder top bar, the save state text truncates instead of running under the buttons next to it.
- The canvas now shows live saved sections (`sectionRef`) when the app's own block list has no `sectionRef` definition: the editor tells the canvas the saved sections collection.
- The Sections tab gives each thumbnail a fixed 2:1 box, so the cards no longer jump while pictures load, and variant cards keep their height.
- A carousel with one hand-made slide no longer splits it into several slides.
- A collection list's pager no longer becomes a grid cell.
- On the canvas, a paged list that leaves out the current document no longer shifts its page boundaries.
- A list filtered by the current document shows nothing on a page without one.
- A top-level `$page` binding in a template no longer shows as broken.

## [0.4.0] - 2026-11-07

### Upgrade notes

- 0.3.0 reached npm only as `0.3.0-next.1`. 0.4.0 holds the changes of 0.3.0 too, so read both sections when you move from 0.2.x.
- **Template `conditions` needs a migration.** The templates collection always has the new `conditions` JSON field, so the database needs a `builder_templates.conditions` column (on Postgres) on every site with templates. Dev databases with `push: true` get it on `pnpm dev`. For production, run `pnpm payload migrate:create` after the upgrade and deploy the migration. Without it, reads of the templates collection fail.
- Cache Components: `ThemeStyle` now renders its read inside its own `<Suspense>` boundary. Sites that wrapped it in `<Suspense>` or a `'use cache'` component can keep the wrapper. See the README's "Cache Components".

### Added

- `listCollections` on `websiteBuilder` and `builderMcpTools`: more collections the collection list block can show, after the collections with a `url`. Use it for data collections without pages (testimonials, team members); their items have no `$url`. The block's `collection` select and `ids` relationship, the binding field lists and the MCP tools include them. `websiteBuilder` throws on a slug that is not a collection. Sites no longer need to call `prepareBlocks(blocks, [...routed, 'testimonials'])` before `websiteBuilder` for this.
- `templates.admin`: merged into the templates collection's `admin` options (for example `group` or `hidden`), as `savedSections.admin` and `theme.admin` already were. The plugin adds no other collection or global without it.
- Cache Components: `ThemeStyle` reads the Theme global inside its own `<Suspense>` boundary (fallback: nothing), so a route with `cacheComponents: true` no longer fails on it, also in the `<head>`. Its `payload` prop also takes the promise from `getPayload({ config })`, so the connection is made inside the boundary. A site's own `'use cache'` wrapper (with `cacheTag` of the theme's cache tag) keeps the theme in the static shell. New README section: "Cache Components".
- Lightbox: the dialog and its backdrop fade in and out (Escape too), the photo grows in on open and slides on each step, with fades only under reduced motion. A photo that is still loading after 150 ms shows a ring (`data-lightbox-loading`). A visible photo number (`count`, default on, `data-lightbox-count`). A set holds each `src` once; `data-lightbox-skip` (`LIGHTBOX_SKIP_ATTRIBUTE`) leaves an image out of the set, and a click on it opens the set at the photo with its `src`. On close the page image of the last photo gets a bubbling `lightbox-close` event (`LIGHTBOX_CLOSE_EVENT`). `photoSet` and `openIndex` are the set rules as pure functions.
- Filter links drop the list's page number (`?page=N`), so a new filter starts at page 1. `PAGE_PARAM` moved to `payload-canvas/core`; `payload-canvas/react` still exports it.
- Opt-in built-in blocks: `builtinBlocks({ include, icons })` in `payload-canvas/blocks` and `builtinComponents({ icons })` in `payload-canvas/react`. Leave a type out of `include` to replace it with your own block. See the README's "Built-in blocks".
- The **Icon** built-in (`icon`): one icon of the site's icon set. The definition takes the names as plain strings; the component map takes the icon components (`IconMap`). Decorative unless it has a `label`.
- The **Disclosure** and **Accordion** built-ins (`disclosure`, `accordion`): a native `<details>` with `summary` and `content` slots and a CSS height animation, and a list of them with an optional one-open-at-a-time mode. `faqItems(layout, blocks)` and `faqJsonLd(items)` build FAQPage JSON-LD from accordions with `faqSchema` on.
- The **Lightbox** built-in (`lightbox`): images in its slot open full screen in a native modal dialog, by click or keyboard, with arrow keys, an optional `group` across lightboxes and alt-text captions. Client component.
- The **Carousel** built-in (`carousel`): its `slides` slot as a scroll-snap track or fading slides, with arrows (optional `previous`/`next` slots for their content), dots, loop and autoplay with a pause button. Keyboard arrows on the track, slide labels, and reduced motion respected. Client component.
- The **Table of contents** built-in (`tableOfContents`): links to the H2 headings of a rich text prop, bound to the document's rich text field. `headingId(text)` and `lexicalHeadings(value, tag)` in `payload-canvas/blocks` give the shared heading ids.
- The **Filter link** built-in (`filterLink`): a link that sets, toggles (`multiple`) or clears one URL query value for collection list `queryFilters`, keeps the other values and marks the current filter with `aria-current="true"`. `filterHref()` is the same rule as a pure function.
- The **Media backdrop** built-in (`mediaBackdrop`): a photo or a muted looping video (upload or URL, with a poster) behind its `children` slot, with priority loading, the media focal point and an optional overlay. The video never plays under reduced motion. `builtinBlocks({ mediaCollection })` sets its upload collection.
- Site classes in the Styles panel: a **Site classes** group lists the CSS entry's own static `@utility` classes, with an optional `/* @canvas Group: Label */` comment above the rule, and toggles them on the block. `StyleTokens.siteClasses` (`{ name, label?, group?, css }`) carries them; `listBlocks` (MCP) and the assistant's prompt list them. `classList` already held these names, but mixed into every Tailwind class.
- Sections: a block without a `className` key gets its type's `defaultClassName`. `websiteBuilder` and `builderMcpTools` fill it in the app's `sections`; `withDefaultClassNames(blocks, definitions)` does the same for seeds. `className: ''` keeps a block without classes. Saved sections stay as saved.
- `repeat` `as`: `div` (default, the 0.3.0 output) or `none`, which renders the rows with no wrapper as direct children of the parent. The canvas measures an element with `display: contents` by the box around its children, so the editor can select such a repeat (and a block with the `contents` class).
- `<path>.$url` bindings: the page URL of a related document (`categories.0.$url`, `home.region.$url`), from the site's `resolveLink`. `bindingRelations(collections)` in `payload-canvas/core` maps relationship fields to their collections; pass it as `relations` to `RenderLayout` and `loadLayoutData`. The plugin sends it to the canvas (`BuilderClientConfig.relations`, `CanvasInit.relations`). A `{ relationTo, value }` value works without it. The TODO's `urlOf(collection, doc)` is the existing `resolveLink`.
- `collectionList` `ids` (picked documents in pick order; a relationship to the listable collections in the plugin), `sort: "$random"` (a seeded shuffle of the newest 100 matches; `loadLayoutData` takes `randomSeed`, default a new seed per call), and `paginate: "pages"` with crawlable `?page=N` links that keep the other URL params (`pagerClassName`, `pageLinkClassName`; the current link has `aria-current="page"`). `attachListItems` takes the page links as a third argument and puts them in the runtime `$pages` prop. New in `payload-canvas/react`: `pageLinks`, `pageOf`, `PAGE_PARAM`, `RANDOM_SORT`, `LIST_PAGES_PROP` and `ListPages`.
- `field` `format`: a binding formatter for the value (`currency:AUD`, `number`, `date:en-AU:Australia/Brisbane`, `firstSentence`). New in `payload-canvas/core`: `formatBindingValue`.
- Heading ids: `headingIds: true` on `field` and `richText` gives each rich-text heading an `id` from its text (repeats get `-2`, `-3`). New in `payload-canvas/core`: `headingId` and `richTextHeadings`, which list the headings with the same ids.
- `$visible` comparisons: `field>3`, `field>=3`, `field<3` and `field<=3` for numbers, and `field#` for the number of items of a list (`galleryImages#>=3`, `services#=0`).
- Class props: a top-level `text` field with `admin.custom.builderClasses: true` holds Tailwind classes. `collectClasses` (the save hook and the canvas) compiles its values in every locale and its `defaultValue`. The renderer adds the `builder-css` marker and fills a missing value with the default. New in `payload-canvas/core`: `classFields`.
- Inline blocks: a block definition with `inline: true` (an icon, a badge) may go directly inside a `link`. A slot with `allowInline: true` (the link's content slot) accepts every inline type. `websiteBuilder` and `builderMcpTools` apply it with `withInlineBlocks`, so the editor, the checks and the AI tools agree.
- Classes on slots: a slot with `styles: true` takes its own classes in `block.slotClassName` (`{ [slot]: classes }`). The renderer puts them in `slotAttributes[slot].className`, the save hook and the canvas compile them, and the Styles tab gets a **Style target** select for the block or its styled slots. `update` merges them per slot. The `collectionList` `empty` slot takes classes. The MCP tools, the assistant and the JSON Schema know them.
- Block HTML attributes: `block.attrs` `{ id?, ariaLabel?, ariaHidden? }` render as `id`, `aria-label` and `aria-hidden`. The inspector's new **Advanced** tab edits them, `update` merges them per key (`attrs`), and the MCP tools, the assistant and the block JSON Schema know them. An id must be unique in the layout: insert and update refuse a repeated id, duplicates, pastes and section copies leave it out, and `validateLayout` flags it for publishing. Copies of a list item or repeat row leave out the id. New in `payload-canvas/core`: `checkAttrs`, `patchAttrs`, `htmlAttributes`, `htmlIdProblem`, `htmlIdsOf`, `htmlIdClash` and `withoutTakenHtmlIds`.
- Button icons: `defaultBlocks({ icons })` takes the icon names of `builtinBlocks({ icons })` and gives the `button` block `icon`, `iconPosition` (`start` or `end`, default `end`) and `iconClassName` (default `size-4 shrink-0`). `builtinComponents({ icons })` now includes a `button` component that draws the icon (`buttonComponent(icons)` in `payload-canvas/react`). Choice: with an icon, the label moves into its own `<span>` so inline editing skips the icon; buttons without an icon render the same markup as 0.3.0. With icon names, new buttons get `gap-2` in their default classes.
- Control labels: the text of the built-ins' controls is now localized props with the English text as the default, so a site can translate it. `carousel`: `previousLabel`, `nextLabel`, `pauseLabel`, `playLabel`, `dotLabel` ("Slide {n}"), `slideLabel` ("{n} of {count}"), `carouselRole` and `slideRole`. `lightbox`: `closeLabel`, `previousLabel`, `nextLabel` and `countLabel`. `menu`: `toggleLabel` ("Menu"). They sit in a folded **Labels** group in the inspector: a Payload `collapsible` with `admin.initCollapsed: true` now starts folded there. An empty label uses the default, so stored blocks render the same text as before.
- `scroll: { preset: 'recede' }` for stacked cards: the block shrinks to `scale` (default 0.9) and dims to 70 % brightness while its next sibling scrolls from the window's bottom to its top. It runs on a native `ViewTimeline` through Motion's `scroll`, with Motion's JavaScript scroll tracking as the fallback, and not at all under reduced motion. The Motion tab has an **End size** slider for it. `scrollPlan()` in `payload-canvas/core` now returns `{ keyframes: { [property]: values }, offset, target }` (was `{ property, keyframes, offset }`).
- Section variants: `SectionDefinition.variants` (`{ id, label, description?, blocks }`) holds 2 or 3 versions of a section in one file. `websiteBuilder` and `builderMcpTools` list each variant as a section of its own after its section (id `<section id>/<variant id>`, label such as "Hero (Split)", `variantOf`), so the Sections tab, the insert picker, `listSections`, `insertSection` and the assistant offer them. `defineSection` fills variant block ids as `<section id>_<variant id>_N`, and variant blocks get their `defaultClassName`. New: `sectionsWithVariants` and the `SectionVariant` type.
- Template `conditions`: a Payload `where` query (JSON) against the document. Order: the document's own template, then the first published template by name whose conditions match, then the newest default template. `loadTemplate` checks each with one Payload query on the stored document; empty conditions never match, and a query Payload refuses counts as no match. The editor's template notice, the MCP `listTemplates` tool and `TEMPLATE_CONDITIONS_FIELD` and `templateConditions` in `payload-canvas/core` know them. Templates without conditions choose as before.
- Lightbox swipe: on touch screens a sideways swipe steps through the photos (left: next, right: previous), with pointer events and no new dependency. The dialog has `touch-pan-y touch-pinch-zoom`, so pinch zoom still works. A mouse drag does not swipe. `swipeStep(dx, dy)` is the rule as a pure function.
- Pager: long page lists show the first, the last and the pages next to the current one, with `…` gaps (`1 … 4 5 6 … 20`; a gap is `<span data-page-gap aria-hidden="true">`, a link after one has `gapBefore` in `ListPages`). `collectionList` `pageParam` (default `page`) lets two paginated lists on one page page apart, and `pagerLabel` (localized, default "Pages") names the links. Filter links drop `page` and the `pageParam` of every paginated list in the same layout (the runtime `$pageParams` prop from `withPageParams`; `filterHref` takes `pageParams`). New in `payload-canvas/react`: `pageWindow`, `pageParamOf`, `withPageParams` and `LIST_PAGE_PARAMS_PROP`; `pageOf` and `pageLinks` take the param as an optional last argument.
- `loadedLists(layout)` in `payload-canvas/react` and `payload-canvas/react/server`: the collection lists of a layout after `loadLayoutData` (`{ blockId, collection, docs }[]`, in display order, hidden lists left out), for ItemList JSON-LD without a second query. Choice: a reader over the loaded layout (each list already carries its documents), so `loadLayoutData` keeps returning a `Layout`.
- `listItem` `link`: an optional link group (like `button`) that makes the item text a link, `<li><a href>text</a></li>`, with internal references when `linkCollections` is set. Choice: one link per item, not links inside the text. The text stays a plain `text` prop, so stored items render the same, inline editing and Enter/Backspace splitting keep working, and the MCP tools and the assistant set it like any link. Links inside the text would need a rich text item, which breaks the plain-text split and join. An item made by Enter has no link. A list inside a `link` block must not use it (nested links); the field and AI descriptions say so.
- Menu dropdowns: a `menu` item takes `children`, one level of `{ label, link }`, and its own link becomes optional. In the inline list it renders a native `<details>` dropdown beside the item's link (an arrow toggle named by the new localized `submenuLabel`, default "{label} menu") or, without a link, with the label as the toggle. Escape closes it and focuses the toggle; focus leaving, a click outside or opening another dropdown closes it. A current child gets `aria-current="page"`, its parent `aria-current="true"`. The small-screen panel shows the children as a nested list. New `MENU_CLASS_MAP` keys: `submenu`, `submenuDetails`, `submenuToggle`, `submenuIcon`, `submenuList`, `submenuLink`, `panelSubList` and `panelSubLink`. Items without children render as before.
- A where builder in the inspector: the collection list's `where` is edited as condition rows (field, operator, value; AND-ed) over the fields of the chosen collection, with **Edit as JSON** for the raw query. A query with `or` or nested groups opens as JSON. The stored where object does not change. A JSON field opts in with `admin.custom.builderWhere: { collectionField }`. `queryFilters` stays JSON.
- Server blocks on the canvas: animation settings (`block.motion`, at every depth) are no longer part of a server block's cache key, so Motion tab edits do not ask the server again. A document saved in the editor (`docChanged`, an image's alt text) makes the server blocks on screen ask again (`ServerBlocks.refresh()`); they keep their output until the new one arrives. The cache by block content (200 results, undo at once) was already there; data changed outside the editor still shows only after a reload.
- Live saved sections: the opt-in `sectionRef` built-in (`builtinBlocks({ include: ['sectionRef'], sectionsCollection })`) shows a saved section's current blocks. `loadLayoutData` and the canvas load them first (`attachSections` in `payload-canvas/react`), one level deep, with ids prefixed by the ref's id; the canvas shows them as repeats, and **Detach section** in the block menu replaces the ref with a copy (`sectionDetachOps`). Saved sections get **Used in** and delete protection when the blocks include `sectionRef`. Choice: the page's stored CSS does not include the section's classes; use `compilePageCss` with the loaded layout.

### Changed

- New projects created by `create-payload-canvas` install `payload-canvas` 0.4.x (`^0.4.0`).
- `ThemeStyle` is no longer an async component: it returns a `<Suspense>` boundary around the read. The rendered tags are the same.

### Fixed

- Site classes: a comment before a rule's `/* @canvas Group: Label */` comment no longer merges with it, so the rule keeps its label. Only the comment right above the rule counts. In the site-starter's CSS, 10 of 32 labels were lost.
- Media backdrop and image: Payload's default 50/50 focal point no longer sets `object-position`, so the block's position classes crop the photo. Any other focal point still wins. New `builtinComponents({ mediaUrl })` (and `mediaBackdropComponent(mediaUrl)`) maps the media backdrop's upload URLs, for example absolute URLs to paths; they were used exactly as stored.
- `prepareBlocks(blocks, listCollections)` in `payload-canvas/blocks`: the block preparation of `websiteBuilder` and `builderMcpTools` (`listCollectionsOf`, then `withInlineBlocks`) as a function. A site's own list lacked it, so a seed's `validateLayout` refused an icon in a link and checked a list's `ids` as text. `listCollectionsOf` is exported too.
- Pager: the page-1 link was `?`, so it rendered as `/guides?`. New `loadLayoutData` option `path` (`/guides`): the page links start with it, and page 1 is the path with the other query values, or the bare path. `pageLinks` takes it as its last argument. Without `path` the links stay relative as before.
- README, "Table of contents": headings with the same text get `-2`, `-3` ids, as the code does. It said they share one id.

## [0.3.0] - 2026-10-21

### Added

- The **Repeat** block (`repeat`): repeats its `item` slot once per row of an array or hasMany field of the current document (`path`), for example FAQs, rates, a photo gallery, the services of a model or tags. `limit` and `offset` pick the rows. `collection` names the related collection, so `$url` links to each related document. Blocks in the item bind to the row's fields and to `$item` (the row value, for example an upload for an image). It works in templates, inside collection list items and inside other repeats. On the canvas the first row is editable and the other rows are repeats. Without a current document the site shows nothing. After `loadLayoutData`, a repeat outside list items carries its rows as `$items`. See the README's "Repeat the rows of a field".
- Item bindings in collection lists and repeats: `$index` (the item number from 1), `$parent.<path>` (the enclosing document) and `$page.<path>` (the page's own document).
- Binding expressions: fallback chains (`heading|name`), formatters (`publishedAt|date:en-AU:Australia/Brisbane`, `price|currency:AUD`, `price|number`, `bio|firstSentence`) and template strings (`"Enquire about {{name}}"`). See the README's "Binding syntax".
- Conditional blocks: the `$visible` binding key shows a block only when its condition holds: `"field"` (filled), `"!field"` (empty), `"field=value"`, `"field!=value"`. A hidden block renders nothing on the site and shows dimmed on the canvas.
- Collection list `queryFilters`: `{ param: { value: where } }` filters by the page's URL query. Pass it as the new `loadLayoutData` option `query` (`URLSearchParams` or a Next.js `searchParams` object). Values of one param are OR-ed, params are AND-ed. The canvas shows lists without these filters. Routes should send `noindex, follow` for filtered URLs.
- Date tokens in a list's `where` and `queryFilters`: `$now`, `$now-30d`, `$now+12h`.
- Collection list `offset`, `depth` (`1` or `2`) and an `empty` slot that shows when no document matches.
- `image`: `priority` (loads eagerly with `fetchpriority="high"`) and `sizes`. The media focal point sets `object-position`.
- `heading`: `accent` words render as `<em>`.
- `stack` `as`: `ol`, `ul`, `li`, `dl`, `dt`, `dd`, `figure`, `figcaption`, `p` and `span`.
- In `payload-canvas/core`: `bindingValue` with expressions, `bindingPaths`, `isVisible`, `BINDING_FORMATTERS`, `repeatRows`, `repeatRowContext`, `listItemContext`, `itemSources`, `scopeSources` and `repeatAncestors`. In `payload-canvas/react`: `withDateTokens` and the `ListQueryParams` type.
- Binding checks, the outline and the inspector read the row's fields inside a repeat and offer `$item`, `$index`, `$parent` and `$page`. The inspector shows an expression binding with a preview of its value.

### Changed

- `TemplateContext` has the optional fields `item`, `index`, `parent` and `page` for list and repeat items.

0.2.2 was never released. Its Field list block is the Repeat block here.

## [0.2.1] - 2026-10-21

### Added

- Collection list filters. `filterField` lists only documents related to the current document (the one a template renders). `filterBy` says how: `current` (default) lists documents whose field holds the current document, `shared` lists documents that share a value of the field with the current document, and `linked` lists the documents the current document's field points to. With `shared` or `linked` and no values, the list is empty. On a normal page the filter is ignored. `where` adds a static Payload `where` query. The site, server blocks and the canvas preview of a template build the same query (`listQueries`). See the README's "Filter a collection list".
- `defineSection()` in `payload-canvas` and `payload-canvas/blocks`: write sections without block ids. It fills each missing id as `<section id>_1`, `_2`, … and throws on a missing `id` or `label` or a repeated block id. Input type: `SectionInput`.

## [0.2.0] - 2026-10-16

### Added

- One source of truth for existing Payload blocks: when a collection's builder `field` is its own Payload `blocks` field, the builder edits that field itself. Canvas, Payload's editor, REST and the Local API read and write the same value, with Payload's hooks, validation, access, versions and locales. No second copy, no migration, no per-document switch. The round trip keeps every stored value. Data the field cannot hold (classes, animations, bindings, hidden blocks, other block types) is refused with a reason. See the README's "Using existing Payload blocks".
- `decodePayloadBlocks`, `encodePayloadBlocks`, `payloadBlocksProblems` and `payloadBlocksStorage` in `payload-canvas`.
- With a Payload blocks field, what Payload's hooks store shows in the builder after each save, and every live endpoint and MCP tool checks read access to the stored blocks and update access to the field.

- Whole-page editing with page regions: the collection option `regions` names document fields that the page shows outside the layout. The canvas shows the whole page through the app's page frame (`createCanvasServer({ frame })`, `siteRegion`, `LayoutOutlet`), and editors select a region, edit its text and images in place, and edit every field in the settings drawer at that field. Changes save to the document as the user, with field access, conflict checks, drafts, undo and redo. Regions are never dragged, duplicated or deleted. Sites without regions see no change.
- `GET {api}/builder/live/:collection/:id/regions` and `POST {api}/builder/live/:collection/:id/fields` (only for collections with regions).
- `saved` events list the other fields a save changed (`fields`).

### Changed

- New projects created by `create-payload-canvas` install `payload-canvas` 0.2.x.
- Builder collections disable bulk editing and reject bulk updates (`where`) with 403 or 409. Update each document by ID so every save uses the write gate. This also prevents bulk publish, unpublish, trash changes and folder moves. Use the document's Edit view for those actions. Payload's bulk update reads documents before their individual save hooks, which could overwrite concurrent edits.
- Custom implementations of the exported `SessionManager` interface must implement `currentDoc`, `withCurrentDoc` and `resetFor`. Live document ids now accept `string | number`; `sessionTargetOf` still supports callers that supply only `collections`.

- `migrateBlocksField` is now only for sites that want builder-only features (classes, animations, bindings, templates): the README no longer tells sites to copy their blocks to edit them in the builder.

- The canvas route is a server page that imports the canvas server action and passes it to a small client component with `BuilderCanvas` (README, Install step 6). A `'use client'` page that imports the action leaves the client components of server-rendered blocks out of the route's client manifest in an installed package.

### Fixed

- Native Payload version restores update an open builder after the transaction commits. Revert and restore require access to the full source layout.
- Failed builder restores and Revert keep the previous saved or unsaved state. A refused action on a saved page creates no draft. Nested template saves keep each document's save sequence and hook changes separate.
- Flush waits for a committed save's field-hook changes to reach the live session. Until then, other guarded JSON saves return 409 instead of overwriting those changes. Background saves resume after the changes apply.
- Restore and Revert pause background saves and layout sync through their save or rollback. Concurrent actions run in order, and flush waits for the action. Other JSON document saves during the action return 409 and can be retried after it finishes. Committed outside edits survive failed actions. Pending outside sync retries after read failures and discards reads older than a newer outside save.
- Live streams check every intermediate edit with its original block ancestors and sibling values. Protected values cannot escape in a batch that later removes them. Published-only readers cannot receive live drafts.
- Live draft access is checked before each streamed event in both storage modes, including unsaved edits. Access checks use the document's current fields after every committed save, including saves that leave the layout unchanged. Failed refreshes refuse access.
- Publish and unpublish stop when saving pending edits fails. A queued save no longer creates an identical draft after publication. Startup updates inside `onInit` release the write gate correctly.
- The write gate installs database signals and tracks failed Local API calls during adapter initialization, before `onInit` or data migrations. Repeated updates with separate requests in one transaction share that transaction's gate.
- Region undo records pending edits before saving, orders undo and redo requests, preserves retryable history, and restores a missing translation without copying its fallback. Reconnecting reloads region fields.
- Re-entering region text before its saved frame arrives uses the latest edit. Queued image changes use the preceding save as their base. Undo and redo buttons work while a field save runs, and retryable undo survives a newer edit.
- Escape in drawer popups preserves the focus trap, including portalled row menus. Open drawers renew their protection; abandoned holders expire after Payload's lock duration.
- Page frames keep fallback content during retries, follow delayed layout outlets, select visible region copies, and discard stale renders after inline edits.

- Closing the builder's settings drawer right after an edit no longer loses it. Its Close button and Escape closed the form before autosave ran. With draft autosave, the drawer now saves the edit first, through the form's own autosave request (access, hooks, the write gate and the stale-form checks apply; it never publishes), and closes when that worked. A refused save keeps the drawer open with the input and the errors. Escape inside an open select menu, listbox, menu, dialog or popup in the drawer closes only that popup: Payload's modal provider closes the topmost modal on every Escape that reaches the document, so the drawer sends that Escape to the popup alone. Without autosave nothing changes: "Save draft" and Payload's "Leave without saving?" stay as they are.
- The Layers count groups digits in the browser's locale ("1,001 blocks").

- Payload blocks field: copied rows from another page or a saved section get new ids. A page keeps its own row ids through remove, save, undo and save. Duplicates within a page also get new ids.
- Payload blocks field: a cleared prop, a cleared block name and a value removed inside an array row are cleared in Payload too, instead of coming back from the stored value.
- Payload blocks field: named tabs enforce their read access, and unnamed groups preserve field clearing and copied row-id protection.
- Labels in the builder's settings drawer point at their inputs again. Payload names drawer labels with the edit depth (`field-title-2`) while several of its inputs keep `field-title`. Selects and relationships (react-select inputs) there get their field's label as their name, as in the inspector.
- A publish problem of a document field goes away when that field is saved (settings drawer, page region, rename). Problems of other fields and of blocks stay until the next publish checks them.

- Overlapping saves of one builder document no longer lose a change: a session save and a settings drawer autosave run one after the other (the write gate). A save that cannot get its turn fails with a 409 instead. `saved` events go out after the database committed the save, never after a rollback or a failed commit.
- Live endpoints pass the document id in the collection's id type (Payload's `parseDocumentID`), so Publish and the other actions work on databases with number ids. Collections with text ids keep text.

## [0.1.1] - 2026-10-09

- The npm READMEs show the drag-and-drop GIF and screenshots.

## [0.1.0] - 2026-10-06

First public release as two packages: `payload-canvas` (the plugin, the admin editor and the React renderer in one package) and the CLI `create-payload-canvas`.

### Plugin and admin editor (`payload-canvas`)

- `websiteBuilder()` Payload plugin. For every collection you list, it adds a layout JSON field, a hidden generated-CSS field, a hidden `builderRefs` field and a **Builder** document tab. Payload keeps save, drafts, autosave, versions, access control and the document lock for the other fields.
- Full-screen builder view at `/admin/builder/<collection>/<id>` with one top bar: title rename, status, save state, undo and redo, canvas widths, preview, a page settings drawer, **Publish changes**, unpublish, revert to published, versions and restore.
- Editor: Layers, Blocks and Sections tabs, a canvas iframe with zoom and resizable width, drag and drop on the canvas and in the layers tree (a drop line or a smooth mode), a "+" between blocks with an insert picker, copy and paste, context menus, keyboard shortcuts, resizable panels.
- Inspector built from Payload's own inputs: text, rich text (Lexical), uploads, relationships, arrays, selects. Block props run Payload's `validate`, field hooks and field `access`.
- Inline editing on the canvas: text, textarea and rich text props, and images (replace from the library, upload, drop a file, alt text), in the default blocks and in your own components. `editableText()` and `editableImage()` mark elements that the automatic mapping cannot find.
- Styles panel: visual controls for layout, spacing, size, position, typography, background, border and effects that read and write Tailwind v4 classes, with breakpoints, states and a class box with autocomplete.
- CSS generation: the save hook compiles only the classes a layout uses, against the app's own Tailwind entry and plugins. The canvas compiles the same input in the browser. The generated rules match only block elements (`builder-css`).
- 16 default blocks with unlimited nesting: stack, grid, heading, text, rich text, image, video, button, link, menu, list, quote, divider, spacer, collection list and field. `defineBlock()` and `linkField()` for custom blocks, with icons, categories, slot rules and component classes.
- Existing Payload blocks: `fromPayloadBlocks()`, `convertPayloadBlocksLayout()` and `migrateBlocksField()` move a Payload `blocks` field into the builder.
- Theme global: colors, fonts (any Google Font, with metric-matched fallbacks), corner radius and spacing, written as CSS variables.
- Sections: ready-made block trees in the library, sections that editors save (`builder-sections` collection), and real thumbnails.
- Templates for collection documents: a templates collection, bindings from block props to document fields (one relationship hop), the Field block and the Collection list block.
- Animations per block (`block.motion`): entrance with stagger, hover, press, scroll and loop, with a Motion tab and preview.
- Localization: one shared layout with translated props, a locale switcher and translation marks.
- References: "Used in" join fields on media and delete protection for files that a layout still uses. `backfillReferences()` fills the field for existing documents.
- Multiplayer: one live session per document over Server-Sent Events, with presence and live edits from people and AI agents. Sessions live in one server process.
- AI assistant panel with adapters for OpenRouter, Cloudflare AI Gateway, Cloudflare Workers AI, OpenAI-compatible servers and Anthropic, plus a fake adapter for tests. Image generation with separate image adapters.
- MCP tools for `payload-mcp-toolkit` (`builderMcpTools()`): list blocks and sections, read and validate layouts, apply operations, insert sections, generate images, preview URLs, templates and binding sources.
- Layout validation against schemas built from the block fields. Broken layouts block every save. Unfinished blocks block only publishing.
- Tested core: layout operations with inverse operations, tree helpers, drop targets, class parsing.

### React renderer (`payload-canvas/react`)

- `RenderLayout` Server Component and the default block components.
- `payload-canvas/react/server`: `loadLayoutData`, `loadTemplate`, `loadTheme`, `ThemeStyle` and `createCanvasServer` (server components in the canvas).
- `payload-canvas/react/canvas`: `BuilderCanvas`, the runtime for the editor's canvas iframe, with inline text and image editing.
- `fromPayloadComponent(s)` to reuse existing block components, link resolution for link groups and rich text links, and the animation runtime on `motion` (loaded only on pages with animations).

### create-payload-canvas

- Scaffolds the starter app: copies it from a checkout or downloads it from GitHub, writes `.env` with a new `PAYLOAD_SECRET`, creates the Postgres database, installs dependencies and seeds demo content. Every question has a flag (`--yes` for no questions). `--packages <path>` packs `payload-canvas` from a local checkout. It never runs `payload migrate`.

### Packaging

- `payload-canvas` ships ESM JavaScript, `.d.ts` files and the admin `.scss` files in `dist/`, one output file per source file, with `'use client'` directives kept. Apps need no `transpilePackages` and no own `sass` install.
- Peer dependencies: `payload`, `@payloadcms/ui`, `@payloadcms/richtext-lexical` `^3.90.0`, `next` `^16.3.0`, `react` and `react-dom` `^19.2.0`, `tailwindcss` `^4.3.0`. Optional: `@anthropic-ai/sdk`, `payload-mcp-toolkit`, `zod`.
- Tested with a blank `create-payload-app` project (Payload 3.90.2, Next.js 16.3.3, React 19.2.6, Postgres) in `next dev` and `next build` + `next start`.

[0.1.0]: https://github.com/jon8800/payload-canvas/releases/tag/v0.1.0
