// The options of websiteBuilder().

import path from 'node:path'
import type { CollectionConfig, Payload } from 'payload'

import type { AbTestsOptions } from '../abtests'
import type { AiOptions } from '../ai/types'
import type { ClassesOptions } from '../classes'
import type { CommentsOptions } from '../comments'
import type { RegionOption } from '../core/regions'
import type { BlockDefinition, EditorOptions, SectionDefinition } from '../core/types'
import type { CssOptions, FontFamilies, TailwindPlugins } from '../css'
import type { ThemeOptions } from '../theme/config'
import type { FormsOptions } from './forms'
import type { ReferencesOptions } from './references'
import type { SavedSectionsOptions } from './sections'
import type { StaticPagesOptions } from './staticPages'

export type BuilderCollectionOptions = {
  /**
   * Name of the builder's field. Default "layout". The field's own type says how the layout is
   * stored:
   * - a Payload `blocks` field of the collection: the builder edits that field itself, the one
   *   source of truth. Payload's editor, hooks, validation, access and versions keep working on it;
   *   the builder offers only its block types (from `fromPayloadBlocks`) and keeps nothing the field
   *   cannot hold (no Tailwind classes, animations, bindings, hidden blocks; translations in
   *   Payload's editor).
   * - a `json` field, or no field with that name: the builder's own JSON layout, with every feature.
   */
  field?: string
  /**
   * Frontend path of a document. Used for preview. Collections with a `url` can be shown by the
   * collection list block.
   */
  url?: (doc: Record<string, unknown>) => string
  /**
   * Documents render through templates: the plugin adds the templates collection and a `template`
   * relationship (sidebar) to this collection. The site loads the template with `loadTemplate`
   * from `payload-canvas/react/server`.
   */
  templates?: boolean
  /**
   * Top-level fields the builder replaced but the collection still has, for example the old
   * `blocks` field after `migrateBlocksField`. Publish in the builder keeps their published value,
   * so only the builder content goes live. Without it, Publish publishes the old field's latest
   * draft too. Remove the names when you remove the fields.
   */
  legacyFields?: string[]
  /**
   * Fixed parts of the page that show ordinary document fields outside the layout, for example a
   * header made of `title`, `subtitle` and `coverImage`. The fields stay where they are; the
   * builder shows the whole page through the app's page frame (`createCanvasServer({ frame })`)
   * and lets editors edit these fields on the canvas and in the settings drawer. A region is
   * never dragged, duplicated or deleted. Paths go through groups and named tabs ("header.title");
   * fields in rows, collapsibles and unnamed tabs are named directly. Left out: the builder shows
   * the layout alone. See the docs' "Whole-page editing" section.
   */
  regions?: RegionOption[]
  /**
   * `true`: the canvas shows the app's page frame (`createCanvasServer({ frame })`) around the
   * layout also without regions, for example the site's header and footer. Mark a part that is
   * another builder document with `part(…)` in the frame: the editor shows it read only and offers
   * to open it in the builder. Collections with `regions` always show the frame.
   */
  frame?: boolean
  /**
   * How the layout is translated when Payload's `localization` is on. `'props'` (the default):
   * one layout structure for every locale; props whose field says `localized: true` hold a value
   * per locale. `false`: the layout is not translated (one set of values for every locale).
   * A separate layout per locale (`localized: true` on the whole field) is not supported yet.
   */
  localization?: 'props' | false
  /**
   * `false`: the editor of this collection offers no sections: no Sections tab and no "Save as
   * section…". The `forms` option sets it, because form fields are not page sections.
   */
  sections?: false
}

export type TemplatesOptions = {
  /** Slug of the templates collection. Default "builder-templates". */
  slug?: string
  /** Hooks for the templates collection, e.g. `afterChange` to revalidate the pages that use templates. */
  hooks?: CollectionConfig['hooks']
  /** Merged into the collection's `admin` options (e.g. `group`, `hidden`). */
  admin?: CollectionConfig['admin']
  /** `false`: template layouts are not translated. Default: as the collections (`'props'`). */
  localization?: 'props' | false
  /**
   * `true`: the canvas shows the app's page frame around a template's layout, as the collection
   * option `frame` does for pages. The frame gets the template as `document` and the sample
   * document as `context`.
   */
  frame?: boolean
}

export type WebsiteBuilderOptions = {
  collections: Record<string, BuilderCollectionOptions>
  /** Default: defaultBlocks(). */
  blocks?: BlockDefinition[]
  /**
   * More collections the collection list block can show, after the collections with a `url`:
   * data collections without pages of their own, such as testimonials or team members. Their
   * items have no `$url`. Each slug must be a collection of the config.
   */
  listCollections?: string[]
  /**
   * The app's Tailwind CSS. Required in every mode, also when the builder edits a Payload blocks
   * field: the canvas compiles Tailwind against the entry, and the editor reads its breakpoints and
   * theme from it. Checked at startup: no `entry` stops the app with a message that says what to
   * pass; an `@plugin` of the entry missing from `plugins` is logged as an error.
   */
  css: {
    /** Path to the app's Tailwind entry CSS, absolute or relative to process.cwd(). */
    entry: string
    /** Every plugin the entry loads with `@plugin "<id>"`, by that id. */
    plugins?: TailwindPlugins
    /**
     * The font families the site really uses, by font variable name (`sans`, `heading`, `mono`, …).
     * The plugin's theme global already supplies its fonts; use this only for fonts set at runtime
     * some other way. Its names win over the theme's. Names left out keep `var(--font-<name>)`.
     */
    fontFamilies?: (payload: Payload) => FontFamilies | Promise<FontFamilies>
  }
  /** Frontend route that renders the canvas iframe. Default "/builder-canvas". */
  canvasPath?: string
  /** Ready-made sections shown in the editor's library and offered to AI tools. */
  sections?: SectionDefinition[]
  /**
   * Sections people save from the editor ("Save as section…" in a block's menu). The plugin adds
   * a collection for them (slug "builder-sections"); the library lists them under "Saved", and the
   * MCP tools and the AI assistant can insert them. On by default; `false` turns it off.
   */
  savedSections?: SavedSectionsOptions | false
  /**
   * Live editing: every open editor and every AI agent (MCP) edits one shared in-memory session
   * per document, and the server saves its draft about a second after the last change (only when
   * the stored layout would change: a save that changes nothing makes no draft version). Sessions
   * live in one app server process: with several servers, route each document to one server.
   */
  live?: { heartbeatMs?: number }
  /**
   * @deprecated Has no effect. Several people can always edit a layout at once. Payload's
   * document locking stays on for the other fields (Edit view, settings drawer); the builder view
   * never takes the lock. Set `lockDocuments: false` on a collection to turn the lock off.
   */
  multiplayer?: boolean
  /** Options for the templates collection. It exists when a collection sets `templates: true`. */
  templates?: TemplatesOptions
  /**
   * The AI assistant in the editor. Presence enables it. `ai.adapter` connects it to a model API,
   * e.g. `openRouterAdapter()` from `payload-canvas/ai/openrouter`. Without an adapter
   * the panel shows the setup card. See docs/ai/providers.md.
   */
  ai?: AiOptions
  /**
   * The theme global (colors, fonts, radius, spacing) with color, font and slider pickers. On by
   * default; `false` leaves it out. Render it on the site with `ThemeStyle` from
   * `payload-canvas/react/server`. See the docs' "Theme" section.
   */
  theme?: ThemeOptions | false
  /**
   * Editor behaviour, e.g. `{ dragMode: 'smooth', dropOutlines: false }` (see the docs' "Drag and
   * drop" section), or `{ openInBuilder: true }`: opening a saved document goes straight to the builder.
   */
  editor?: EditorOptions
  /**
   * References: a hidden `builderRefs` field on every builder collection lists the media and
   * documents its layout uses. Upload collections the blocks use (e.g. media) get a "Used in" list
   * and refuse to delete documents that are still used. On by default; `false` turns it off. See
   * the docs' "References and Used in" section.
   */
  references?: ReferencesOptions | false
  /**
   * Editable classes: a collection of named classes (`card`, `btn-primary`) with Tailwind classes
   * and custom CSS, edited in the Styles panel. A change restyles every block that uses the class,
   * without a deploy. On by default; `false` turns it off. Render the stylesheet on the site with
   * `ClassesStyle` from `payload-canvas/react/server`. See the docs' "Editable classes" section.
   */
  classes?: ClassesOptions | boolean
  /**
   * Comments on the canvas: people who may change a page leave comments on its blocks, reply and
   * resolve them in the builder, live for everyone. Stored in a `builder-comments` collection, never
   * in the layout. On by default; `false` turns it off. See the docs' "Comments" section.
   */
  comments?: CommentsOptions | boolean
  /**
   * A/B tests: visitors see one of up to four versions of a block or section, and the editor shows
   * which one works best. Pages stay static. Adds the test blocks, a list of tests in the admin and
   * a hidden collection with the daily numbers. On by default; `false` turns it off. See the docs'
   * "A/B tests" page.
   */
  abTests?: AbTestsOptions | boolean
  /**
   * The form builder: a full-screen builder for the forms of `@payloadcms/plugin-form-builder`
   * (add that plugin before this one). The form's fields are its own `fields` blocks field; the
   * right panel edits the form's settings when no field is selected. The canvas shows the form
   * through the app's page frame (`createCanvasServer({ frame })`). See the docs' "Form builder".
   */
  forms?: FormsOptions | boolean
  /**
   * Clears Next's cache of the site's pages when content they show is published, unpublished or
   * deleted, so the pages can be static. Off by default: a site with cache hooks of its own does
   * not need it. `context.disableRevalidate` skips it for a save. See "Keep pages static" in the docs.
   */
  staticPages?: StaticPagesOptions | boolean
}

/**
 * `css` of websiteBuilder() as the compile needs it: the entry as an absolute path. Throws a
 * message that says what to pass when `css.entry` is missing.
 */
export function resolveCssOptions(css: WebsiteBuilderOptions['css'] | undefined, cwd = process.cwd()): CssOptions {
  if (!css || typeof css !== 'object' || typeof css.entry !== 'string' || css.entry.trim() === '') {
    throw new Error(
      "[websiteBuilder] `css.entry` is missing. Pass the path to the app's Tailwind entry CSS, absolute or relative to the folder the app starts in, " +
        "for example `css: { entry: 'src/app/globals.css' }`. Every builder needs it, also one that edits a Payload blocks field: " +
        'the canvas compiles Tailwind against it, and the editor reads its breakpoints and theme from it. ' +
        "When the entry has @plugin lines, pass those plugins too: `css: { entry, plugins: { '@tailwindcss/typography': typography } }`.",
    )
  }
  if (css.plugins !== undefined && (css.plugins === null || typeof css.plugins !== 'object' || Array.isArray(css.plugins))) {
    throw new Error(
      "[websiteBuilder] `css.plugins` must be an object that maps each @plugin id of the CSS entry to the plugin, for example `{ '@tailwindcss/typography': typography }`.",
    )
  }
  return { entry: path.resolve(cwd, css.entry), plugins: css.plugins }
}
