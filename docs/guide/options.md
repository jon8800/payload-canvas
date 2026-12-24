# Plugin options

```ts
websiteBuilder({
  collections: {
    pages: { field: 'layout', url: (doc) => `/${doc.slug}` },
    posts: { templates: true, url: (doc) => `/blog/${doc.slug}` },
  },
  blocks,                      // default: defaultBlocks()
  listCollections: ['testimonials', 'team'], // more collections for the collection list block
  sections,                    // ready-made sections for the library and AI tools
  savedSections: { slug: 'builder-sections' }, // sections people save; `false` turns it off
  css: {
    entry: 'src/app/(frontend)/globals.css',
    plugins: { '@tailwindcss/typography': typography },
  },
  canvasPath: '/builder-canvas',
  templates: { slug: 'builder-templates', admin: { group: 'Design' } },
  live: { heartbeatMs: 15000 },
  ai: { adapter: openRouterAdapter({ apiKey: process.env.OPENROUTER_API_KEY }) }, // the AI assistant
  theme: { admin: { group: 'Settings' } }, // the Theme global; `false` leaves it out
  editor: { dragMode: 'smooth', openInBuilder: true }, // drag and drop style; open saved documents in the builder
  references: { usedIn: ['media'], protectDelete: ['media'] }, // "Used in" lists; `false` turns them off
  forms: true,                 // the form builder for @payloadcms/plugin-form-builder
})
```

| Option | Type | What it does |
|---|---|---|
| `collections` | `Record<slug, { field?, url?, templates? }>` | The collections that get the builder. Required. |
| `collections[slug].field` | `string` | Name of the builder's field. Default `layout`. Its type decides the storage. A Payload `blocks` field of the collection: the builder edits that field itself, the one source of truth (see [Using existing Payload blocks](./payload-blocks.md#using-existing-payload-blocks)). Otherwise the builder's JSON layout: the generated CSS goes in `<field>Css`, and a `json` field with this name (also inside rows, collapsibles or unnamed tabs) is reused and moved to the top level. |
| `collections[slug].url` | `(doc) => string` | The frontend path of a document. AI tools use it for preview links. The collection list block uses it for links. |
| `collections[slug].templates` | `boolean` | Documents render through templates. See [Templates](./templates.md#templates-and-binding). |
| `collections[slug].legacyFields` | `string[]` | Top-level fields the builder replaced but the collection still has (the old `blocks` field after `migrateBlocksField`). **Publish** in the builder keeps their published value, so only the builder content goes live. See [Using existing Payload blocks](./payload-blocks.md#using-existing-payload-blocks), step 7. |
| `collections[slug].regions` | `{ name, label?, fields, panel?, sections? }[]` | Fixed parts of the page that show ordinary document fields outside the layout (a header made of the title and an image). The builder shows and edits the whole page. Left out: the layout alone. `panel: true`: the right panel edits the region's fields itself, and shows them when no block is selected (the form builder's settings use it). `sections: [{ label, fields }]` puts a panel region's fields under headings that open and close (the first starts open); a `group` field in no section gets a section of its own. See [Whole-page editing](./regions.md#whole-page-editing-regions-outside-the-layout). |
| `collections[slug].frame` | `boolean` | `true`: the canvas shows the app's page frame around the layout also without regions, for example the site's header and footer. See [The site's header and footer on the canvas](./regions.md#the-sites-header-and-footer-on-the-canvas). |
| `collections[slug].sections` | `false` | The editor of this collection offers no sections: no Sections tab and no "Save as section…". The `forms` option sets it. |
| `collections[slug].localization` | `'props' \| false` | With Payload `localization` on: `'props'` (the default) translates localized props in one shared layout; `false` keeps one set of values. See [Localization](./localization.md#localization). |
| `blocks` | `BlockDefinition[]` | The blocks editors can use. Default `defaultBlocks()`. The site and the canvas read the list from here. |
| `staticPages` | `true \| { collections?, ignoreGlobals?, tags? }` | Clears the site's static pages when content they show changes. Off by default. See [Keep pages static](./rendering.md#keep-pages-static). |
| `classes` | `{ slug?, sheetSlug?, access?, admin?, hooks? } \| false` | The shared classes. On by default. See [Editable classes](./styling.md#editable-classes). |
| `listCollections` | `string[]` | More collections the collection list block can show, after the collections with a `url`. Use it for data collections without pages of their own, such as testimonials or team members. Their items have no `$url`. Each slug must be a collection of the config. Pass the same list to `builderMcpTools`. |
| `sections` | `SectionDefinition[]` | Ready-made sections. See [Sections](./sections.md#sections). |
| `savedSections` | `{ slug?, access?, admin?, hooks? } \| false` | The collection for sections people save in the editor. Default slug `builder-sections`; default access: users of the admin collection (`admin.user`) and MCP keys. `false` turns it off. See [Saved sections](./sections.md#saved-sections). |
| `css.entry` | `string` | Your Tailwind entry CSS, absolute or relative to `process.cwd()`. Required, also when the builder edits a Payload blocks field: the canvas compiles Tailwind against it, and the editor reads its breakpoints and theme from it. Without it the app does not start, and the error says what to pass. |
| `css.plugins` | `Record<id, plugin>` | Tailwind plugins by the id your CSS uses in `@plugin "<id>"`. Pass the imported module, so Next bundles it. Every `@plugin` line of the entry needs one. At startup the plugin compiles the entry once and logs an error that names each missing plugin. Until you add it, `/api/builder/canvas-css` and `/api/builder/style-tokens` answer 500 with the same message, and the editor shows it. |
| `canvasPath` | `string` | The canvas route. Default `/builder-canvas`. |
| `templates.slug` | `string` | Slug of the templates collection. Default `builder-templates`. |
| `templates.hooks` | `CollectionConfig['hooks']` | Hooks for the templates collection, for example to revalidate pages. |
| `templates.admin` | `CollectionConfig['admin']` | Merged into the templates collection's `admin` options, for example `group` or `hidden`. |
| `templates.frame` | `boolean` | `true`: the canvas shows the app's page frame around a template's layout. See [The site's header and footer on the canvas](./regions.md#the-sites-header-and-footer-on-the-canvas). |
| `live.heartbeatMs` | `number` | Interval of the keep-alive message on the live event stream. Default 10 s. |
| `multiplayer` | `boolean` | Deprecated, no effect. Several people can always edit a layout at once, and Payload's document lock stays on for the other fields. See [Multiplayer editing](./multiplayer.md#multiplayer-editing). |
| `ai` | `AiOptions` | Turns on the AI assistant in the editor. See [AI assistant](./ai.md#ai-assistant). |
| `theme` | `ThemeOptions \| false` | The Theme global. On by default. `false` leaves it out. See [Theme](./styling.md#theme). |
| `editor.dragMode` | `'indicator' \| 'smooth'` | The default drag and drop style. `indicator` (the default) shows a drop line; `smooth` lifts the block and moves the other blocks out of the way. Each user can change it in the editor. See [The builder view](./editor.md#the-builder-view). |
| `editor.dropOutlines` | `boolean` | Thin outlines of every container that takes the dragged block, while you drag. Default `true`. Each user can change it in the editor. See [The builder view](./editor.md#the-builder-view). |
| `editor.canEditDesign` | `({ req, user }) => boolean \| Promise<boolean>` | Who may change the design. Users for whom it returns `false` get content mode: text, images and links only. Default: everyone. See [Content mode for clients](./editor.md#content-mode-for-clients). |
| `editor.checkBeforePublish` | `boolean` | Publish checks the page first and offers to fix what it finds. Default `true`. See [Page checks](./editor.md#page-checks). |
| `editor.openInBuilder` | `boolean` | Opening a saved document goes straight to the builder instead of Payload's form. Default `false`. Run `generate:importmap` after you turn it on. See [The builder view](./editor.md#the-builder-view). |
| `css.fontFamilies` | `(payload) => Record<name, family>` | Font families set at runtime some other way than the Theme global, for the Styles panel's Font list. Its names win over the theme's. |
| `references` | `{ field?, usedIn?, protectDelete?, maxListed? } \| false` | Which media and documents each layout uses: "Used in" lists and delete protection. On by default. `false` turns it off. See [References and Used in](./references.md#references-and-used-in). |
| `forms` | `{ collection?, integrations? } \| boolean` | The form builder for the forms of `@payloadcms/plugin-form-builder` (add that plugin first). Default slug `forms`. `integrations`: sending answers to Slack, Mailchimp, a webhook and more, on by default, `false` turns it off ([Integrations](./forms.md#integrations)). See [Form builder](./forms.md#form-builder). |
| `comments` | `{ slug?, access?, admin?, hooks? } \| boolean` | Comments on blocks in the builder, stored in a `builder-comments` collection. On by default. `false` turns it off. See [Comments on the canvas](./multiplayer.md#comments-on-the-canvas). |
| `abTests` | `{ consent?, respectDoNotTrack?, analytics?, trustedIpHeader?, slug?, countsSlug?, admin? } \| boolean` | A/B tests of blocks and sections. On by default. `false` turns it off. See [A/B tests](./ab-testing.md). |

For each listed collection the plugin adds:

- the layout field (`json`) with the editor as its field component,
- a hidden `<field>Css` field that stores `{ hash, css }`,
- a hidden virtual rich text field, when a block has a rich text prop,
- a hidden `builderRefs` relationship field that lists the media and documents the layout uses (see [References and Used in](./references.md#references-and-used-in)),
- the **Builder** document tab, a link to the full-screen view (`/admin/builder/<slug>/<id>`; the plugin adds this root view once for all collections),
- a `beforeChange` hook that validates the layout and compiles its CSS, takes the layout from the live session while one is open, and rejects a save from an out-of-date form (see [Multiplayer editing](./multiplayer.md#multiplayer-editing)),
- a `beforeOperation` and an `afterChange` hook for the live session and Payload's document lock.

It also adds these endpoints (signed-in users only):

| Endpoint | Use |
|---|---|
| `GET /api/builder/canvas-css` | The stylesheets the canvas compiles from. |
| `GET /api/builder/style-tokens` | Theme tokens and class names for the Styles panel. |
| `GET /api/builder/live/:collection/:id/events` | Server-Sent Events stream of one document's live session. |
| `POST /api/builder/live/:collection/:id/commit` | Applies one batch of operations to the live session (editors). |
| `POST /api/builder/live/:collection/:id/awareness` | Sends your selection and pointer to the other editors. |
| `POST /api/builder/live/:collection/:id/operations` | Applies operations to the live session and returns the new layout (scripts and integrations). |
| `GET /api/builder/live/:collection/:id/meta` | What the builder's top bar shows: title, status, dates, versions count, preview links. |
| `POST /api/builder/live/:collection/:id/publish` | Saves the live session, then publishes the document. |
| `POST /api/builder/live/:collection/:id/unpublish` | Sets the document back to draft. |
| `POST /api/builder/live/:collection/:id/revert` | Drops the draft changes: the live session and the draft get the published version. |
| `POST /api/builder/live/:collection/:id/restore` | Body `{ versionId }`. Restores an older version: the live session and the draft get its layout. With drafts it becomes the draft. |
| `POST /api/builder/live/:collection/:id/validate` | Body `{ block }`. Runs the `validate` functions of the block's props and returns `{ problems: [{ propPath, message }] }`. The inspector calls it while someone edits. |
| `POST /api/builder/ai/chat` | The AI assistant (only with the `ai` option). Streams Server-Sent Events. |
| `GET /api/builder/theme` | The theme as `{ css, fontsHref }` (with the theme on). It uses the global's read access, so it is public by default. |

## Entry points

| Import | Use it in | Holds |
|---|---|---|
| `payload-canvas` | `payload.config.ts` (server) | `websiteBuilder`, `defineBlock`, `defaultBlocks`, `fromPayloadBlocks`, `migrateBlocksField`, `formSubmissionConditions`, types |
| `payload-canvas/forms` | anywhere | form display conditions (`withFormConditions`, `hiddenFormFields`, `describeConditions`), field settings (`withFormFieldSettings`, `withStoredWidth`), answer checks (`formAnswerProblem`, `fileProblem`, `filesProblem`), the extra field types (`moreFormFields`), the email fields (`withFormEmailFields`) and merge tags (`mergeTags`, `formEmailMessage`), `formFieldType`, `formFieldSlug`, `FORM_SETTINGS_REGION`, forms on pages (`formBlocks`, `formBlockMode`, `formBlockFields`, `formDataFromBlock`, `formBlockFromDoc`, `withSavedFormFields`, `withPublicForms`, `publicFormDoc`). See [Form builder](./forms.md#form-builder)., the contract of a form integration of your own (`FormIntegration`, `integrationError`) |
| `payload-canvas/forms/react` | client components (its pure helpers anywhere) | the running form for your own renderer: `CanvasForm`, `useCanvasForm`, `useFormField`, `useFormSubmit`, `FormLookProvider`, `formBlockView`. See [Render forms with your own components](./forms.md#render-forms-with-your-own-components). |
| `payload-canvas/blocks` | anywhere | `defaultBlocks`, `defineBlock`, `linkField`, `fromPayloadBlocks`, `prepareBlocks`, `listCollectionsOf`, `BUILDER_CSS_CLASS`, `withBuilderCssClass` |
| `payload-canvas/blocks/client` | your site's own client components | `filterHref` and its types. No block definitions, so it adds almost nothing to the browser's JavaScript. New in 0.6.11. |
| `payload-canvas/core` | anywhere | layout types, `normalizeLayout`, `validateLayout`, `applyOperations`, tree helpers, `convertPayloadBlocksLayout`, `toPayloadBlock`, `fieldReferences`, `rowLabel` |
| `payload-canvas/css` | server | `compileClasses`, `getStyleTokens`, `tracingIncludes` |
| `payload-canvas/theme` | anywhere | `themeCss`, `themeVariables`, `themeOutput`, `deriveColors`, `googleFontsHref`, `themeConfigOf`, theme types |
| `payload-canvas/theme-client` | Payload import map, or your own fields | `ThemeColorField`, `ThemeFontField`, `ThemeSliderField` |
| `payload-canvas/mcp` | server | `builderMcpTools` |
| `payload-canvas/ai` | server | the `AiAdapter` type and helpers for writing an adapter |
| `payload-canvas/ai/openrouter`, `/ai/cloudflare-gateway`, `/ai/cloudflare-workers-ai`, `/ai/openai-compatible`, `/ai/anthropic`, `/ai/fake` | `payload.config.ts` (server) | one AI adapter each. See [Adapters](./ai.md#adapters). |
| `payload-canvas/ai/images/openrouter`, `/ai/images/openai`, `/ai/images/cloudflare-workers-ai`, `/ai/images/fake` | `payload.config.ts` (server) | one image adapter each. See [Image generation](./ai.md#image-generation). |
| `payload-canvas/live` | server | the live sessions and endpoints |
| `payload-canvas/client` | Payload import map only | admin client components (layout field, Builder tab, `DocumentEditView` for `openInBuilder`, `ArrayRowLabel`) |
| `payload-canvas/rsc` | Payload import map only | admin server components (the builder view, the tab redirect) |
| `payload-canvas/react` | your site and the canvas (server and client) | `RenderLayout`, `defaultComponents`, `fromPayloadComponent(s)`, `withPageData`, `withLinkComponent`, `lazyBlock`, `renderOnServer`, `editableText`, `editableImage`, `useCanvasMode`, `useCanvasReveal`, `REVEAL_EVENT`, `CANVAS_CONTROL_ATTRIBUTE`, `builtinComponents`, `trackGoal`, `setAbTestConsent`, link helpers, `ThemeLive`, types |
| `payload-canvas/react/server` | server only | `loadLayoutData`, `loadTemplate`, `loadTheme`, `ThemeStyle`, `AbTestScript`, `AB_TEST_SCRIPT_HASHES`, `createCanvasServer` (they call Payload's Local API) |
| `payload-canvas/react/canvas` | client only | `BuilderCanvas`, the runtime for the editor's iframe |
| `payload-canvas/protocol`, `/css-browser` | used by `payload-canvas/react` | the editor–canvas message types, the in-browser CSS compiler. You do not import them yourself. |

Every entry point is ESM with `.d.ts` types. Client components keep their `'use client'` directive in the build.
