import { createRequire } from 'node:module'
import path from 'node:path'
import { MAINTENANCE_COMMANDS } from '../maintain/commands'
import type {
  CollectionBeforeChangeHook,
  CollectionConfig,
  Config,
  Field,
  JSONField,
  Payload,
  PayloadRequest,
  Plugin,
  RichTextField,
} from 'payload'
import { AI_PATH, aiEndpoints } from '../ai/endpoint'
import { aiClientConfig } from '../ai/config'
import { AI_IMAGES_KEY, createImageService } from '../ai/images/service'
import { AI_SETTINGS_KEY, aiSettingsGlobal, aiSettingsRuntime, DEFAULT_AI_SETTINGS_SLUG } from '../ai/settings'
import type { AiOptions } from '../ai/types'
import { defaultBlocks } from '../blocks'
import { checkSectionVariants, cssFieldName, richTextFieldName, sectionsWithDefaultClassNames } from '../core/blocks'
import { bindingRelations, DEFAULT_TEMPLATES_SLUG, DOCUMENT_TEMPLATE_FIELD, TEMPLATE_TARGET_FIELD } from '../core/bindings'
import { localeSettingsOf } from '../core/locale'
import { resolveRegions, type RegionOption } from '../core/regions'
import { sectionsThatFit } from '../core/sections'
import { decodePayloadBlocks, payloadBlocksProblems, payloadBlocksStorage, type PayloadBlocksStorage } from '../core/payloadBlocks'
import {
  EMPTY_LAYOUT,
  type BlockDefinition,
  type BuilderClientConfig,
  type EditorOptions,
  type LocaleSettings,
  type RegionConfig,
  type SectionDefinition,
  type TemplatesClientConfig,
} from '../core/types'
import { applyFontFamilies, cssEntryProblems, getCanvasCssInput, getStyleTokens, type CssOptions, type FontFamilies, type TailwindPlugins } from '../css'
import { DEFAULT_THEME_SLUG, resolveDarkSelectors, THEME_CONFIG_KEY, THEME_PATH, type ThemeOptions, type ThemeServerConfig } from '../theme/config'
import { themeFontFamilies, themeOutput, type ThemeData } from '../theme/css'
import { themeGlobal } from '../theme/global'
import { themeStyleTokens, withThemeVariables } from '../theme/server'
import { variableUsageEndpoint } from '../theme/usage'
import {
  BUILDER_CONFIG_KEY,
  defaultLiveRuntime,
  documentEndpoints,
  installShutdownFlush,
  LIVE_PATH,
  LIVE_RUNTIME_KEY,
  liveEndpoints,
  type BuilderCollectionServer,
  type BuilderServerConfig,
  type SessionManager,
} from '../live'
import { captureFieldSemantics, type FieldRegistry } from '../core/fieldSemantics'
import { FIELD_REGISTRY_KEY } from '../live/fieldChecks'
import { CONTENT_MODE_KEY, withDesignAccess, type ContentModeConfig } from '../live/contentMode'
import { regionEndpoints } from '../live/regions'
import { defaultWriteGate, installLocalApiBoundary, installTransactionSignals, withGateSignals, type WriteGate } from '../live/writeGate'
import {
  keepLockBeforeOperation,
  layoutAfterChange,
  payloadBlocksAfterChange,
  payloadBlocksBeforeChange,
  layoutAfterRead,
  layoutBeforeChange,
  recordOverrideAccess,
  type BindingCheck,
  type FormSync,
} from './hook'
import {
  DEFAULT_SAVED_SECTIONS_SLUG,
  SAVED_SECTIONS_CONFIG_KEY,
  savedSectionsCollection,
  SECTION_LAYOUT_FIELD,
  type SavedSectionsOptions,
  type SavedSectionsServerConfig,
} from './sections'
import { syncSectionBlocks } from './sectionsBuilder'
import { withSectionUsedIn } from './sectionsUsedIn'
import { toJsonSafe } from './jsonSafe'
import { collectionLabel } from './labels'
import { listableCollections, prepareBlocks } from './listCollections'
import { withStaticPages, type StaticPagesOptions } from './staticPages'
import { addReferences, REFERENCES_CONFIG_KEY, resolveReferences, type ReferencesOptions } from './references'
import {
  bindingSources,
  documentTemplateField,
  hasFieldNamed,
  requireBlocksForDefault,
  TEMPLATE_LAYOUT_FIELD,
  TEMPLATES_CONFIG_KEY,
  templatesCollection,
} from './templates'
import { templateEndpoint } from './templateEndpoint'
import { CLASSES_CONFIG_KEY, resolveClasses, type ClassesOptions } from '../classes'
import { pageCssEndpoint } from '../css/pageSheet'
import { resolveComments, type CommentsOptions } from '../comments'
import { blocksWithBuilderConditions, withBuilderConditions } from '../core/conditions'
import { resolveForms, type FormsOptions } from './forms'
import { formClaimEndpoint, formLiveCheck, formSourceField, formSyncAfterCreate, pageFormSync, sectionFormSync, type SourceField } from './formsSync'
import { FORM_BLOCK, FORM_SLOT, withPageForms } from '../forms/pageForms'

export type { GeneratedCss } from './hook'
export type { FormsOptions } from './forms'
export type { SavedSectionsOptions } from './sections'
export type { ReferencesOptions } from './references'

/**
 * Server-only key in `config.custom`: what the site needs to compile one stylesheet for every
 * layout on a page (`compilePageCss` in `payload-canvas/react/server`).
 */
export const SITE_CSS_KEY = 'websiteBuilderCss'

/** The value under `SITE_CSS_KEY`. */
export type SiteCssConfig = { css: CssOptions; blocks: BlockDefinition[] }

/** Reads the site CSS config the plugin stored on the Payload config. `null` without the plugin. */
export function siteCssConfigOf(payload: { config: { custom?: Record<string, unknown> } }): SiteCssConfig | null {
  const value = payload.config.custom?.[SITE_CSS_KEY] as SiteCssConfig | undefined
  return value?.css && Array.isArray(value.blocks) ? value : null
}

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
   * the layout alone. See the README's "Whole-page editing" section.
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

export type { FontFamilies }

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
   * `payload-canvas/react/server`. See the README's "Theme" section.
   */
  theme?: ThemeOptions | false
  /**
   * Editor behaviour, e.g. `{ dragMode: 'smooth', dropOutlines: false }` (see the README's "Drag and
   * drop" section), or `{ openInBuilder: true }`: opening a saved document goes straight to the builder.
   */
  editor?: EditorOptions
  /**
   * References: a hidden `builderRefs` field on every builder collection lists the media and
   * documents its layout uses. Upload collections the blocks use (e.g. media) get a "Used in" list
   * and refuse to delete documents that are still used. On by default; `false` turns it off. See
   * the README's "References and Used in" section.
   */
  references?: ReferencesOptions | false
  /**
   * Editable classes: a collection of named classes (`card`, `btn-primary`) with Tailwind classes
   * and custom CSS, edited in the Styles panel. A change restyles every block that uses the class,
   * without a deploy. On by default; `false` turns it off. Render the stylesheet on the site with
   * `ClassesStyle` from `payload-canvas/react/server`. See the README's "Editable classes" section.
   */
  classes?: ClassesOptions | boolean
  /**
   * Comments on the canvas: people who may change a page leave comments on its blocks, reply and
   * resolve them in the builder, live for everyone. Stored in a `builder-comments` collection, never
   * in the layout. On by default; `false` turns it off. See the README's "Comments" section.
   */
  comments?: CommentsOptions | boolean
  /**
   * The form builder: a full-screen builder for the forms of `@payloadcms/plugin-form-builder`
   * (add that plugin before this one). The form's fields are its own `fields` blocks field; the
   * right panel edits the form's settings when no field is selected. The canvas shows the form
   * through the app's page frame (`createCanvasServer({ frame })`). See the README's "Form builder".
   */
  forms?: FormsOptions | boolean
  /**
   * Clears Next's cache of the site's pages when content they show is published, unpublished or
   * deleted, so the pages can be static. Off by default: a site with cache hooks of its own does
   * not need it. `context.disableRevalidate` skips it for a save. See "Keep pages static" in the docs.
   */
  staticPages?: StaticPagesOptions | boolean
}

const LAYOUT_FIELD_COMPONENT = 'payload-canvas/client#LayoutField'
const BUILDER_TAB_COMPONENT = 'payload-canvas/client#BuilderTab'
const DOCUMENT_EDIT_VIEW_COMPONENT = 'payload-canvas/client#DocumentEditView'
const PUBLISH_BUTTON_COMPONENT = 'payload-canvas/client#PublishButton'
const BUILDER_VIEW_COMPONENT = 'payload-canvas/rsc#BuilderView'
const BUILDER_REDIRECT_COMPONENT = 'payload-canvas/rsc#BuilderRedirect'
const LAYOUT_DIFF_COMPONENT = 'payload-canvas/rsc#LayoutDiff'
const NO_DIFF_COMPONENT = 'payload-canvas/rsc#NoDiff'
/** Publish and Unpublish for the rows selected in a builder collection's list (admin/list/BulkStatusActions.tsx). */
export const BULK_STATUS_COMPONENT = 'payload-canvas/client#BulkStatusActions'

/**
 * The collection's `beforeListTable` components with the list's Publish and Unpublish. The
 * component shows nothing for a collection without drafts or a user who may not update.
 */
function withBulkStatus<T>(components: T[] | undefined): Array<T | typeof BULK_STATUS_COMPONENT> {
  const list = components ?? []
  return list.some((component) => component === BULK_STATUS_COMPONENT) ? list : [...list, BULK_STATUS_COMPONENT]
}
/** Key of the full-screen builder view in `admin.components.views`. */
export const BUILDER_VIEW_KEY = 'websiteBuilder'
/** Path of the full-screen builder view below the admin route. */
export const BUILDER_VIEW_PATH = '/builder/:collection/:id'
const CANVAS_CSS_PATH = '/builder/canvas-css'
const STYLE_TOKENS_PATH = '/builder/style-tokens'

export { cssFieldName }

/**
 * The website builder plugin. Put it LAST in `plugins`: plugins such as SEO with `tabbedUI`
 * move all fields into tabs, and the layout field must stay a top-level field.
 *
 * Editors open the builder full screen at `{admin}/builder/:collection/:id` (a root admin view
 * without Payload's nav and header). The document's "Builder" tab and the layout field link there.
 */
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

/**
 * `config.bin` with the plugin's CLI commands (`pnpm payload canvas:upgrade`, `canvas:css`; see
 * maintain/commands.ts). Payload imports a command's script only when the command runs. The
 * scripts resolve from the folder the app starts in, as the package's `bin/<name>` export. A key
 * the app uses itself stays the app's. When the package does not resolve (a bundled server), the
 * list stays as it is: the CLI never runs there.
 */
export function withMaintenanceCommands(bin: Config['bin'], cwd = process.cwd()): Config['bin'] {
  const list = bin ?? []
  const added: NonNullable<Config['bin']> = []
  try {
    const require = createRequire(path.join(cwd, 'package.json'))
    for (const command of MAINTENANCE_COMMANDS) {
      if (list.some((entry) => entry.key === command.key)) continue
      // The name is joined at run time, so a bundler does not try to follow it.
      added.push({ key: command.key, scriptPath: require.resolve(['payload-canvas', 'bin', command.script].join('/')) })
    }
  } catch {
    return bin
  }
  return added.length > 0 ? [...list, ...added] : bin
}

/** A CSS endpoint's failure as a message the editor shows and the server logs, not a bare 500. */
function cssFailure(req: PayloadRequest, what: string, error: unknown): Response {
  const message = `[websiteBuilder] ${what} could not be built: ${error instanceof Error ? error.message : String(error)}`
  req.payload.logger.error(message)
  return Response.json({ error: message }, { status: 500, headers: { 'Cache-Control': 'no-store' } })
}

export function websiteBuilder(options: WebsiteBuilderOptions): Plugin {
  return (config: Config): Config => {
    // First: without the CSS entry nothing in the builder works.
    const css = resolveCssOptions(options.css)
    const apiRoute = config.routes?.api ?? '/api'
    const canvasPath = options.canvasPath ?? '/builder-canvas'
    const sourceCollections = config.collections ?? []
    // The form builder: the forms collection joins the builder collections, with its own blocks.
    const forms = resolveForms(options.forms, sourceCollections, options.collections)
    const listedCollections: Record<string, BuilderCollectionOptions> = forms ? { ...options.collections, [forms.slug]: forms.collection } : options.collections
    const live = defaultLiveRuntime()
    const writeGate = defaultWriteGate()
    // Payload's locales. Each builder collection uses them unless it sets `localization: false`.
    const locales = localeSettingsOf(config.localization)
    // Collections whose builder field is their own Payload blocks field (filled below).
    const blocksStorageOf: Record<string, PayloadBlocksStorage> = {}
    const localizationOf = (slug: string): LocaleSettings | null => {
      // A Payload blocks field: the builder edits the default locale; Payload's editor the others.
      if (blocksStorageOf[slug]) return null
      const option = builderOptions[slug]?.localization
      if (option !== undefined && option !== false && option !== 'props') {
        throw new Error(`[websiteBuilder] \`localization\` of "${slug}" must be 'props' or false. A separate layout per locale is not supported yet.`)
      }
      return option === false ? null : locales
    }

    for (const slug of Object.keys(listedCollections)) {
      if (!sourceCollections.some((c) => c.slug === slug)) {
        throw new Error(
          `[websiteBuilder] Collection "${slug}" does not exist. Known collections: ${sourceCollections.map((c) => c.slug).join(', ')}.`,
        )
      }
    }

    // Theme: a global with design tokens, rendered by ThemeStyle (`payload-canvas/react/server`) and the canvas.
    const themeOptions = options.theme === false ? null : (options.theme ?? {})
    const theme: ThemeServerConfig | null = themeOptions
      ? {
          slug: themeOptions.slug ?? DEFAULT_THEME_SLUG,
          cacheTag: themeOptions.cacheTag ?? themeOptions.slug ?? DEFAULT_THEME_SLUG,
          endpoint: `${apiRoute}${THEME_PATH}`,
          // Checked at startup; left out for the default `.dark`.
          ...(themeOptions.darkSelector !== undefined ? { darkSelector: resolveDarkSelectors(themeOptions.darkSelector) } : {}),
        }
      : null
    if (theme && (config.globals ?? []).some((g) => g.slug === theme.slug)) {
      throw new Error(
        `[websiteBuilder] A global named "${theme.slug}" already exists. Remove it (the plugin adds the theme global), set \`theme.slug\` to another name, or set \`theme: false\`.`,
      )
    }
    /** The theme's font families for the Styles panel. Empty without a theme or when the read fails. */
    const themeFamilies = async (payload: Payload): Promise<FontFamilies> => {
      if (!theme) return {}
      const doc = await payload.findGlobal({ slug: theme.slug as never, depth: 0 }).catch(() => null)
      return themeFontFamilies(doc as ThemeData | null)
    }

    // Templates: a collection of layouts for the template-enabled collections.
    const targets = Object.entries(listedCollections).filter(([, o]) => o.templates).map(([slug]) => slug)
    const templatesSlug = options.templates?.slug ?? DEFAULT_TEMPLATES_SLUG
    const withUrl = new Set(Object.entries(listedCollections).filter(([, o]) => o.url).map(([slug]) => slug))
    for (const slug of options.listCollections ?? []) {
      if (!sourceCollections.some((c) => c.slug === slug)) {
        throw new Error(
          `[websiteBuilder] \`listCollections\` names "${slug}", which is not a collection. Known collections: ${sourceCollections.map((c) => c.slug).join(', ')}.`,
        )
      }
    }
    // The collections the collection list block can show: with a `url`, then `listCollections`.
    const listable = listableCollections(listedCollections, options.listCollections)
    const builderOptions: Record<string, BuilderCollectionOptions> = { ...listedCollections }
    // Forms on pages: the app lists a Form block (`formBlocks()`), and each form remembers its block.
    const pageForms = Boolean(forms && options.blocks?.some((b) => b.type === FORM_BLOCK && b.slots?.[FORM_SLOT]))
    let collections = pageForms && forms ? sourceCollections.map((c) => (c.slug === forms.slug ? { ...c, fields: [...c.fields, formSourceField()] } : c)) : sourceCollections
    if (targets.length > 0) {
      if (sourceCollections.some((c) => c.slug === templatesSlug)) {
        throw new Error(
          `[websiteBuilder] A collection named "${templatesSlug}" already exists. Set \`templates.slug\` to another name.`,
        )
      }
      for (const slug of targets) {
        const target = sourceCollections.find((c) => c.slug === slug)
        if (target && hasFieldNamed(target.fields, DOCUMENT_TEMPLATE_FIELD)) {
          throw new Error(
            `[websiteBuilder] Collection "${slug}" already has a field named "${DOCUMENT_TEMPLATE_FIELD}". The plugin needs this name for the document's template.`,
          )
        }
      }
      collections = [
        ...collections.map((c) =>
          targets.includes(c.slug) ? { ...c, fields: [...c.fields, documentTemplateField(c.slug, templatesSlug)] } : c,
        ),
        templatesCollection({
          slug: templatesSlug,
          targets,
          targetLabels: Object.fromEntries(
            sourceCollections.filter((c) => targets.includes(c.slug)).map((c) => [c.slug, collectionLabel(c)]),
          ),
          hooks: options.templates?.hooks,
          admin: options.templates?.admin,
        }),
      ]
      builderOptions[templatesSlug] = {
        field: TEMPLATE_LAYOUT_FIELD,
        ...(options.templates?.localization === false ? { localization: false } : {}),
        ...(options.templates?.frame ? { frame: true } : {}),
      }
    }

    // Saved sections: a collection of sections people saved from the editor.
    const savedSections: SavedSectionsServerConfig | null =
      options.savedSections === false ? null : { slug: options.savedSections?.slug ?? DEFAULT_SAVED_SECTIONS_SLUG }
    // Inline blocks (`inline: true`) may sit in a link: they join its `allow` list. With saved
    // sections on, the live saved section block (`sectionRef`) joins the list, pointed at their collection.
    const prepared = prepareBlocks(options.blocks ?? defaultBlocks(), listable, savedSections?.slug ?? null)
    // Simple `admin.condition` functions of block fields become JSON rules, so the inspector shows
    // and hides those fields (the functions do not survive toJsonSafe). Every server check uses the
    // same list, so a field the inspector hides is not required there either. Others are listed at startup.
    const unsupportedConditions = new Set<string>()
    const noteCondition = (block: string, field: string) => unsupportedConditions.add(`${block}.${field}`)
    // Converted before the page versions are made from them, so both share the same field objects.
    const formFieldBlocks = forms ? blocksWithBuilderConditions(forms.blocks, noteCondition) : []
    // Forms on pages: the Form block gets the forms collection's settings, and its field blocks join the list.
    const blocks = blocksWithBuilderConditions(
      pageForms && forms ? withPageForms(prepared, { fields: formFieldBlocks, settings: forms.settingsFields, collection: forms.slug }) : prepared,
      noteCondition,
    )
    // Variants stay under their section (core/sections.ts): one library card, a switch on the canvas.
    const appSections = options.sections ?? []
    checkSectionVariants(appSections)
    // A section block without a className gets its type's default classes (JSON layouts only).
    const sections = sectionsWithDefaultClassNames(appSections, blocks)
    // With forms on pages the field blocks are in `blocks` already.
    const allTypes = [...blocks, ...(forms && !pageForms ? formFieldBlocks : [])]
    const duplicate = allTypes.find((b, i) => allTypes.findIndex((other) => other.type === b.type) !== i)
    if (duplicate?.type === FORM_BLOCK && forms) {
      throw new Error(
        `[websiteBuilder] Two blocks have the type "${FORM_BLOCK}". With \`forms\` on, the Form block of formBlocks() takes this type. Rename your own "${FORM_BLOCK}" block, or remove it: layouts whose "${FORM_BLOCK}" block stores the form's id in \`props.form\` open as the Form block in "Use a saved form" mode. See "A site block with the type form" in the README.`,
      )
    }
    if (duplicate) {
      throw new Error(
        `[websiteBuilder] Two blocks have the type "${duplicate.type}". Every block type must be unique. For blocks made with fromPayloadBlocks(), set \`prefix\` (for example \`prefix: 'site'\` makes "${duplicate.type}" "site${duplicate.type.charAt(0).toUpperCase()}${duplicate.type.slice(1)}").`,
      )
    }
    // The props' validate, hooks and access, read now: Payload's config sanitizing later adds its
    // default validators and editor hooks to the same field objects (core/fieldSemantics.ts).
    const fieldRegistry = captureFieldSemantics(blocks)
    for (const [slug, o] of Object.entries(listedCollections)) {
      for (const name of o.legacyFields ?? []) {
        const source = sourceCollections.find((c) => c.slug === slug)
        if (name === (o.field ?? 'layout') || !source || !hasFieldNamed(source.fields, name)) {
          throw new Error(
            `[websiteBuilder] \`legacyFields\` of "${slug}" names "${name}", which is ${name === (o.field ?? 'layout') ? 'the builder field itself' : 'not a field of the collection'}. List the old fields the builder replaced.`,
          )
        }
      }
    }

    // A builder field that is the collection's own Payload blocks field stays the source of truth.
    for (const [slug, o] of Object.entries(listedCollections)) {
      const source = sourceCollections.find((c) => c.slug === slug)
      const field = o.field ?? 'layout'
      const found = source ? takeField(source.fields, field).found : undefined
      if (found?.type !== 'blocks') continue
      if (o.templates) {
        throw new Error(
          `[websiteBuilder] "${slug}.${field}" is a Payload blocks field, and templates hold builder JSON layouts. Leave out \`templates\` for "${slug}", or use a json field.`,
        )
      }
      const slugs = [
        ...(found.blocks ?? []).map((b) => (typeof b === 'string' ? b : b.slug)),
        ...((found as { blockReferences?: Array<string | { slug: string }> }).blockReferences ?? []).map((b) => (typeof b === 'string' ? b : b.slug)),
      ]
      // The form's field blocks are its own (first: the page versions go only inside a Form block).
      const definitions = slug === forms?.slug ? [...formFieldBlocks, ...blocks] : blocks
      blocksStorageOf[slug] = payloadBlocksStorage([...new Set(slugs)], definitions, `"${slug}.${field}"`)
    }

    if (savedSections) {
      if (collections.some((c) => c.slug === savedSections.slug)) {
        throw new Error(
          `[websiteBuilder] A collection named "${savedSections.slug}" already exists. Set \`savedSections.slug\` to another name, or \`savedSections: false\`.`,
        )
      }
      collections = [
        ...collections,
        withSectionUsedIn(savedSectionsCollection({ slug: savedSections.slug, blocks, options: options.savedSections || undefined })),
      ]
      // The full-screen builder edits saved sections like pages (no drafts: changes save at once).
      builderOptions[savedSections.slug] = { field: SECTION_LAYOUT_FIELD }
    }
    // Forms on pages: a new submission to a form built on a page or a saved section needs that
    // page or section to still show the form (formLiveCheck), before the app's own checks.
    if (pageForms && forms?.submissions) {
      const sourceField = (slug: string): SourceField | null =>
        slug === savedSections?.slug ? { field: 'blocks', blocks: 'list' } : builderOptions[slug] && slug !== forms.slug ? { field: builderOptions[slug].field ?? 'layout', blocks: 'layout' } : null
      const check = formLiveCheck({ forms: forms.slug, sourceField })
      collections = collections.map((c) =>
        c.slug === forms.submissions ? { ...c, hooks: { ...c.hooks, beforeValidate: [check, ...(c.hooks?.beforeValidate ?? [])] } } : c,
      )
    }
    // References: which media and documents each layout uses ("Used in", delete protection).
    const references = resolveReferences({
      options: options.references,
      collections,
      blocks,
      // Live saved sections (sectionRef): the section lists the pages that show it, and stays while one does.
      ...(savedSections ? { shared: [savedSections.slug] } : {}),
      sources: {
        ...Object.fromEntries(
          Object.entries(builderOptions).filter(([slug]) => slug !== forms?.slug).map(([slug, o]) => {
            const storage = blocksStorageOf[slug]
            if (!storage) return [slug, { layout: o.field ?? 'layout' }]
            // The references index follows the blocks field itself (no copy of the content).
            const decode = (value: unknown) => {
              const result = decodePayloadBlocks(value, storage)
              return result.ok ? result.layout : undefined
            }
            return [slug, { layout: o.field ?? 'layout', decode }]
          }),
        ),
        ...(savedSections ? { [savedSections.slug]: { layout: 'blocks', blocksOnly: true } } : {}),
      },
    })
    // Page regions: document fields outside the layout that the builder shows and edits.
    const regionsOf: Record<string, RegionConfig[]> = {}
    for (const [slug, o] of Object.entries(listedCollections)) {
      if (!o.regions) continue
      if (!Array.isArray(o.regions)) throw new Error(`[websiteBuilder] \`regions\` of "${slug}" must be a list.`)
      if (o.regions.length === 0) continue
      const source = sourceCollections.find((c) => c.slug === slug)
      const field = o.field ?? 'layout'
      const own = [field, cssFieldName(field), richTextFieldName(field), DOCUMENT_TEMPLATE_FIELD, ...(references ? [references.field] : [])]
      regionsOf[slug] = resolveRegions(slug, source?.fields ?? [], o.regions, { fields: new Set(own), legacy: new Set(o.legacyFields ?? []) })
    }
    // The block fields carry their conditions as JSON rules already (above).
    const clientBlocks = toJsonSafe(blocks)
    // Relationship targets of every collection, so the canvas resolves `<path>.$url` bindings.
    const relations = bindingRelations(collections)
    // Editable classes: a collection, a hidden global with the compiled stylesheet, endpoints.
    const classes = resolveClasses(options.classes, { apiRoute, css, blocks, collections, globals: config.globals ?? [] })
    // Comments on the canvas: a collection the editor reads and writes over REST.
    const comments = resolveComments(options.comments, { collections, userSlug: config.admin?.user ?? 'users' })
    const liveCollections: Record<string, BuilderCollectionServer> = Object.fromEntries(
      Object.entries(builderOptions).map(([slug, o]) => [
        slug,
        {
          field: o.field ?? 'layout',
          ...(o.url ? { url: o.url } : {}),
          ...(o.legacyFields?.length ? { legacyFields: o.legacyFields } : {}),
          localization: localizationOf(slug),
          ...(regionsOf[slug] ? { regions: regionsOf[slug] } : {}),
          ...(o.frame ? { frame: true } : {}),
          ...(blocksStorageOf[slug] ? { payloadBlocks: blocksStorageOf[slug] } : blocks.some((def) => def.upgrade) ? { blocks } : {}),
        },
      ]),
    )
    const serverConfig: BuilderServerConfig = {
      collections: liveCollections,
      templates: targets.length > 0 ? templatesSlug : null,
      // The block list the plugin checks against (with forms on pages completed), for the MCP tools.
      blocks,
      ...(pageForms && forms ? { pageForms: { collection: forms.slug, settings: forms.settings } } : {}),
    }
    const views = config.admin?.components?.views
    if (views?.[BUILDER_VIEW_KEY]) {
      throw new Error(`[websiteBuilder] An admin view named "${BUILDER_VIEW_KEY}" already exists. The plugin needs this name for the builder view.`)
    }

    // Bindable fields of every template target and every collection the list block can show.
    // The plugin's own fields are left out.
    const templates: TemplatesClientConfig | null =
      targets.length > 0
        ? {
            collection: templatesSlug,
            sources: bindingSources({
              collections: collections.filter((c) => c.slug !== templatesSlug),
              slugs: [...new Set([...targets, ...listable])],
              skip: Object.fromEntries(
                Object.entries(builderOptions).map(([slug, o]) => {
                  const field = o.field ?? 'layout'
                  // Hidden fields count as bindable, so the plugin's own hidden ones are named here.
                  const plugin = [field, cssFieldName(field), richTextFieldName(field), builderConfigFieldName(field), DOCUMENT_TEMPLATE_FIELD]
                  return [slug, new Set(references ? [...plugin, references.field] : plugin)]
                }),
              ),
              withUrl,
            }),
          }
        : null
    const clientTemplates = templates ? toJsonSafe(templates) : null
    // Bindings are checked against the data model: a template's root reads its target collection.
    const bindingCheck = (slug: string): BindingCheck | undefined =>
      templates
        ? {
            sources: templates.sources,
            collectionOf: (doc) => {
              if (slug !== templatesSlug) return null
              const target = doc[TEMPLATE_TARGET_FIELD]
              return typeof target === 'string' ? target : null
            },
          }
        : undefined

    const fieldNames: Record<string, string> = {}
    // Image generation: one service (and one hourly limit) for the assistant, the editor and the MCP tools.
    // AI settings: a global where an admin pastes API keys. The endpoints read them per request.
    const aiSettingsOptions = options.ai && options.ai.settings !== false ? (options.ai.settings ?? {}) : null
    const aiSettings = options.ai && aiSettingsOptions ? aiSettingsRuntime(options.ai, aiSettingsOptions, `${apiRoute}${AI_PATH}`) : null
    if (aiSettings && (config.globals ?? []).some((g) => g.slug === aiSettings.slug)) {
      throw new Error(
        `[websiteBuilder] A global named "${aiSettings.slug}" already exists. Set \`ai.settings.slug\` to another name, or set \`ai.settings: false\`. (Default slug: "${DEFAULT_AI_SETTINGS_SLUG}".)`,
      )
    }
    const imageService = options.ai
      ? createImageService(options.ai, { resolveKey: aiSettings ? (payload) => aiSettings.keyFor(payload, 'images') : null })
      : null

    const next: Config = {
      ...config,
      // `pnpm payload canvas:upgrade` and `canvas:css` (maintain/).
      bin: withMaintenanceCommands(config.bin),
      // The write gate hears of every commit, rollback and failed Local API save from the first one
      // on, also without onInit (`payload migrate`) and in migrations on connect (live/writeGate.ts).
      ...(config.db ? { db: withGateSignals(config.db, writeGate) } : {}),
      admin: {
        ...config.admin,
        components: {
          ...config.admin?.components,
          views: {
            ...views,
            // Root views with three path segments render without Payload's nav and header.
            [BUILDER_VIEW_KEY]: { Component: BUILDER_VIEW_COMPONENT, path: BUILDER_VIEW_PATH, meta: { title: 'Builder' } },
          },
        },
      },
      collections: collections.map((collection) => {
        const collectionOptions = builderOptions[collection.slug]
        if (!collectionOptions) return references ? addReferences(collection, references) : collection
        const field = collectionOptions.field ?? 'layout'
        fieldNames[collection.slug] = field
        const storage = blocksStorageOf[collection.slug]
        const clientConfig: BuilderClientConfig = {
          collection: collection.slug,
          field,
          // A Payload blocks field offers its own block types only.
          // Its blocks have no style controls there: a Payload block stores no classes or animations,
          // also when the definition turns styles on for the builder's JSON layouts. Blocks with
          // class keys (form fields) keep their classes.
          blocks: storage ? toJsonSafe(storage.blocks.map(withoutStyles)) : clientBlocks,
          canvasPath,
          cssEndpoint: `${apiRoute}${CANVAS_CSS_PATH}`,
          tokensEndpoint: `${apiRoute}${STYLE_TOKENS_PATH}`,
          // Only sections the field can store as they are.
          sections:
            collectionOptions.sections === false
              ? []
              : storage
                ? sectionsThatFit(appSections, (list) => payloadBlocksProblems({ version: 1, blocks: list }, storage).length === 0)
                : sections,
          liveEndpoint: `${apiRoute}${LIVE_PATH}`,
          templates: clientTemplates,
          ai: options.ai ? aiClientConfig(options.ai, `${apiRoute}${AI_PATH}`) : null,
          savedSections: savedSections && collectionOptions.sections !== false ? { collection: savedSections.slug } : null,
          themeEndpoint: theme ? theme.endpoint : null,
          // A Payload blocks field stores no classes.
          classes: classes && !storage ? classes.client : null,
          comments: comments ? comments.client : null,
          editor: {
            dragMode: options.editor?.dragMode ?? 'indicator',
            dropOutlines: options.editor?.dropOutlines ?? true,
            openInBuilder: options.editor?.openInBuilder ?? false,
          },
          validateTypes: [...fieldRegistry.types('validate')],
          localization: localizationOf(collection.slug),
          // Simple `admin.condition` functions become JSON rules, so the inspector can show and hide panel fields.
          ...(regionsOf[collection.slug]
            ? { regions: toJsonSafe(regionsOf[collection.slug].map((r) => ({ ...r, fields: r.fields.map((f) => ({ ...f, field: withBuilderConditions(f.field) })) }))) }
            : {}),
          ...(collectionOptions.frame ? { frame: true } : {}),
          ...(storage ? { storage: 'payload-blocks' as const, payloadRootTypes: [...storage.rootTypes] } : {}),
          ...(Object.keys(relations).length > 0 ? { relations } : {}),
          ...(forms ? { forms: { collection: forms.slug, submissions: forms.submissions } } : {}),
        }
        const isSections = collection.slug === savedSections?.slug
        const formSync = pageForms && forms && !storage ? pageFormSync({ collection: collection.slug, layoutField: field, forms: forms.slug, settings: forms.settings }) : null
        const built = addBuilder(collection, {
          field,
          clientConfig,
          blocks,
          css,
          sessions: live.sessions,
          bindings: bindingCheck(collection.slug),
          // Runs after the layout hook, so it sees the live session's layout.
          afterLayout: collection.slug === templatesSlug && targets.length > 0 ? [requireBlocksForDefault] : isSections ? [syncSectionBlocks] : [],
          // A saved section's `blocks` follow its layout, which the live session protects.
          ownFields: [...(references ? [references.field] : []), ...(isSections ? ['blocks'] : [])],
          fieldRegistry,
          localization: localizationOf(collection.slug),
          writeGate,
          payloadBlocks: storage,
          // Forms on pages are written to the forms collection on publish. Saved sections write theirs
          // from their `blocks`, after those are set (sectionFormSync, below).
          ...(formSync && !isSections ? { formSync } : {}),
        })
        // A new document has no id in the save hook: its forms are written after the create.
        const withForms = formSync ? withFormSyncHooks(built, { collection: collection.slug, field, isSections, formSync }) : built
        // After the layout hook, so the references follow the layout the session guard put in.
        // Publishing a page publishes the classes it uses that have unpublished changes.
        const withClasses = classes && !storage ? classes.withPublish(withForms, field) : withForms
        return references ? addReferences(withClasses, references) : withClasses
      })
        .concat(classes ? [withDesignAccess(classes.collection)] : [])
        .concat(comments ? [comments.collection] : []),
      // Server-only: the MCP tools read the live runtime from here, so they share the bus and lock.
      custom: {
        ...config.custom,
        [LIVE_RUNTIME_KEY]: live,
        [FIELD_REGISTRY_KEY]: fieldRegistry,
        [BUILDER_CONFIG_KEY]: serverConfig,
        [CONTENT_MODE_KEY]: { canEditDesign: options.editor?.canEditDesign } satisfies ContentModeConfig,
        [SITE_CSS_KEY]: { css, blocks } satisfies SiteCssConfig,
        ...(classes ? { [CLASSES_CONFIG_KEY]: classes.server } : {}),
        ...(templates ? { [TEMPLATES_CONFIG_KEY]: templates } : {}),
        ...(theme ? { [THEME_CONFIG_KEY]: theme } : {}),
        ...(savedSections ? { [SAVED_SECTIONS_CONFIG_KEY]: savedSections } : {}),
        ...(references ? { [REFERENCES_CONFIG_KEY]: references } : {}),
        ...(imageService ? { [AI_IMAGES_KEY]: imageService } : {}),
        ...(aiSettings ? { [AI_SETTINGS_KEY]: aiSettings } : {}),
      },
      globals: [
        ...(config.globals ?? []),
        // The theme is design: content mode cannot change it (nor the classes, above).
        ...(themeOptions ? [withDesignAccess(themeGlobal(themeOptions), ['update'])] : []),
        ...(classes ? [classes.global] : []),
        ...(options.ai && aiSettingsOptions ? [aiSettingsGlobal(options.ai, aiSettingsOptions)] : []),
      ],
      // A failed GraphQL or REST request ends its builder saves without a transaction (live/writeGate.ts).
      hooks: {
        ...config.hooks,
        afterError: [...(config.hooks?.afterError ?? []), ({ req }) => writeGate.failRequest(req)],
      },
      endpoints: [
        ...(config.endpoints ?? []),
        ...liveEndpoints({ collections: liveCollections, blocks, runtime: live, heartbeatMs: options.live?.heartbeatMs, fieldRegistry }),
        // Region fields: only when a collection has regions.
        ...(Object.keys(regionsOf).length > 0 ? regionEndpoints({ collections: liveCollections, runtime: live, gate: writeGate }) : []),
        ...documentEndpoints({
          collections: liveCollections,
          templates: serverConfig.templates,
          sections: savedSections?.slug ?? null,
          runtime: live,
          // The publish check uses the same binding rules as the save hook of each collection.
          check: { blocks, bindings: bindingCheck(templatesSlug), fieldRegistry },
        }),
        // The template a document renders through, for the editor's empty page.
        ...(targets.length > 0 ? [templateEndpoint({ collections: liveCollections, templatesSlug, targets })] : []),
        // "Move into this page": the Form block takes over a saved form that no other page uses.
        ...(pageForms && forms ? [formClaimEndpoint({ forms: forms.slug, settings: forms.settings, collections: liveCollections, runtime: live })] : []),
        ...(classes ? classes.endpoints : []),
        // The page stylesheets of `pageCssLink` (`payload-canvas/react/server`).
        pageCssEndpoint(),
        ...(options.ai
          ? aiEndpoints({
              ai: options.ai,
              images: imageService ?? undefined,
              settings: aiSettings,
              collections: liveCollections,
              blocks,
              sections,
              savedSections,
              getTokens: (req) => (req ? themeStyleTokens(req.payload, css) : getStyleTokens(css)),
              templates: templates ? { slug: templatesSlug, sources: templates.sources } : null,
              forms: forms ? { slug: forms.slug, blocks: formFieldBlocks } : null,
            })
          : []),
        {
          path: CANVAS_CSS_PATH,
          method: 'get',
          handler: async (req) => {
            if (!req.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
            // With the theme's variables, so `bg-brand` works on the canvas. Not cached: a theme save changes it.
            try {
              const input = await getCanvasCssInput(await withThemeVariables(req.payload, css))
              return Response.json(input, { headers: { 'Cache-Control': 'private, no-cache' } })
            } catch (error) {
              return cssFailure(req, 'The canvas CSS', error)
            }
          },
        },
        {
          path: STYLE_TOKENS_PATH,
          method: 'get',
          handler: async (req) => {
            if (!req.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
            let tokens: Awaited<ReturnType<typeof themeStyleTokens>>
            try {
              tokens = await themeStyleTokens(req.payload, css)
            } catch (error) {
              return cssFailure(req, 'The style tokens', error)
            }
            const custom = await Promise.resolve(options.css.fontFamilies?.(req.payload)).catch(() => undefined)
            const families = { ...(await themeFamilies(req.payload)), ...custom }
            const fonts = applyFontFamilies(tokens.fonts, families)
            // Not cached by the browser: the fonts follow the theme global.
            return Response.json({ ...tokens, fonts }, { headers: { 'Cache-Control': 'private, no-cache' } })
          },
        },
        ...(theme
          ? [
              variableUsageEndpoint(),
              {
                // The theme as CSS and a Google Fonts URL, for ThemeLive in the canvas. Read access applies.
                path: THEME_PATH,
                method: 'get' as const,
                handler: async (req: PayloadRequest) => {
                  const doc = await req.payload.findGlobal({ slug: theme.slug as never, depth: 0, req, overrideAccess: false }).catch(() => null)
                  if (!doc) return Response.json({ error: 'Not found' }, { status: 404 })
                  return Response.json(themeOutput(doc as ThemeData, { darkSelector: theme.darkSelector }), { headers: { 'Cache-Control': 'no-store' } })
                },
              },
            ]
          : []),
      ],
      onInit: async (payload) => {
        // The adapter's init already did this (withGateSignals); again here for a `db` that came
        // in some other way. Before the app's own onInit saves anything: the write gate learns
        // from the adapter itself when a transaction committed or rolled back…
        installTransactionSignals(payload.db as never, writeGate)
        // …and when a Local API update ended, also a failed one without a transaction.
        installLocalApiBoundary(payload as never, writeGate)
        await config.onInit?.(payload)
        // The CSS entry and its @plugin lines, checked once at startup: a plugin missing from
        // `css.plugins` would otherwise fail only when the builder loads. Not awaited: startup does
        // not wait for a Tailwind compile.
        void cssEntryProblems(css).then(
          (problems) => {
            for (const problem of problems) payload.logger.error(`[websiteBuilder] ${problem}`)
          },
          () => {},
        )
        if (unsupportedConditions.size > 0) {
          payload.logger.warn(
            `[websiteBuilder] These block fields have an admin.condition the builder cannot read, so the inspector always shows them: ${[...unsupportedConditions].join(', ')}. Add admin.custom.builderCondition to each (see "Custom blocks" in the README).`,
          )
        }
        // Save unsaved live edits when the server stops.
        installShutdownFlush(live.sessions)
        for (const [slug, field] of Object.entries(fieldNames)) {
          // A Payload blocks field stays where the collection put it.
          if (blocksStorageOf[slug]) continue
          const collection = payload.config.collections.find((c) => c.slug === slug)
          const topLevel = collection?.fields.some((f) => 'name' in f && f.name === field)
          if (topLevel) continue
          payload.logger.error(
            `[websiteBuilder] The "${field}" field of "${slug}" is no longer a top-level field. A plugin listed after websiteBuilder moved it (for example SEO with tabbedUI). Put websiteBuilder last in "plugins".`,
          )
        }
      },
    }
    if (!options.staticPages) return next
    const start = [...Object.keys(builderOptions), ...(options.listCollections ?? []), ...(forms ? [forms.slug] : [])]
    const ownGlobals = [theme?.slug, classes?.global.slug, aiSettings?.slug].filter((slug): slug is string => Boolean(slug))
    return withStaticPages(next, options.staticPages === true ? {} : options.staticPages, start, ownGlobals)
  }
}

/**
 * Forms on pages: the form sync after a create (`formSyncAfterCreate`), and for saved sections the
 * sync of their `blocks` after `syncSectionBlocks` (`sectionFormSync`).
 */
function withFormSyncHooks(collection: CollectionConfig, args: { collection: string; field: string; isSections: boolean; formSync: FormSync }): CollectionConfig {
  const source: SourceField = args.isSections ? { field: 'blocks', blocks: 'list' } : { field: args.field, blocks: 'layout' }
  return {
    ...collection,
    hooks: {
      ...collection.hooks,
      beforeChange: [
        ...(collection.hooks?.beforeChange ?? []),
        ...(args.isSections ? [sectionFormSync({ collection: args.collection, layoutField: args.field, formSync: args.formSync })] : []),
      ],
      afterChange: [...(collection.hooks?.afterChange ?? []), formSyncAfterCreate({ collection: args.collection, source, formSync: args.formSync })],
    },
  }
}

type EditViews = Extract<
  NonNullable<
    NonNullable<NonNullable<NonNullable<CollectionConfig['admin']>['components']>['views']>['edit']
  >,
  { root?: never }
>

type AddBuilderArgs = {
  field: string
  clientConfig: BuilderClientConfig
  blocks: BlockDefinition[]
  css: CssOptions
  sessions: SessionManager
  bindings?: BindingCheck
  /** beforeChange hooks that run after the layout hook. */
  afterLayout?: CollectionBeforeChangeHook[]
  /** More server-owned fields the stale-save check leaves out (the references field). */
  ownFields?: readonly string[]
  /** The props' validate, hooks and access. */
  fieldRegistry: FieldRegistry
  /** The locales of localized props, or null. */
  localization: LocaleSettings | null
  /** One save at a time per document. */
  writeGate: WriteGate
  /** The builder field is the collection's own Payload blocks field: its block types. */
  payloadBlocks?: PayloadBlocksStorage
  /** Forms on pages: writes the page's Form blocks to the forms collection (`pageFormSync`). */
  formSync?: FormSync
}

function addBuilder(collection: CollectionConfig, args: AddBuilderArgs): CollectionConfig {
  if (args.payloadBlocks) return addPayloadBlocksBuilder(collection, args, args.payloadBlocks)
  const { field, clientConfig, blocks, css, sessions, bindings, afterLayout = [], ownFields, fieldRegistry, localization, formSync } = args
  const cssField = cssFieldName(field)
  const gate = args.writeGate.hooks(collection.slug)

  // An existing field with this name (also inside rows, collapsibles or unnamed tabs) is reused
  // and moved to the top level.
  const { fields, found } = takeField(collection.fields, field)
  if (found && found.type !== 'json') {
    throw new Error(wrongFieldTypeMessage(collection.slug, field, found.type))
  }
  // (A `blocks` field never gets here: addPayloadBlocksBuilder edits it in place.)
  if (fields.some((f) => 'name' in f && f.name === cssField)) {
    throw new Error(
      `[websiteBuilder] Collection "${collection.slug}" already has a field named "${cssField}". The plugin needs this name for the generated CSS.`,
    )
  }

  const base: JSONField = found ?? { name: field, type: 'json', defaultValue: { ...EMPTY_LAYOUT, blocks: [] } }
  const layoutField: JSONField = {
    ...base,
    // Field logic of block props (plugin/hook.ts): the operation's overrideAccess for field access,
    // and the props' afterRead hooks and read access on every read.
    hooks: {
      ...base.hooks,
      beforeValidate: [recordOverrideAccess(), ...(base.hooks?.beforeValidate ?? [])],
      afterRead: [...(base.hooks?.afterRead ?? []), layoutAfterRead({ field, blocks, registry: fieldRegistry, localization })],
    },
    admin: {
      ...base.admin,
      components: { ...base.admin?.components, Field: LAYOUT_FIELD_COMPONENT, Diff: base.admin?.components?.Diff ?? LAYOUT_DIFF_COMPONENT },
      custom: { ...base.admin?.custom, builder: clientConfig },
    },
  }
  const generatedCssField: JSONField = {
    name: cssField,
    type: 'json',
    // Hidden, and no row of generated CSS in Versions > compare.
    admin: { hidden: true, components: { Diff: NO_DIFF_COMPONENT } },
    // A virtual layout (saved sections) needs no stored CSS: the site never renders it directly.
    ...(base.virtual ? { virtual: true } : {}),
  }
  const richText = richTextSupportField(blocks, field)
  if (richText && fields.some((f) => 'name' in f && f.name === richText.name)) {
    throw new Error(
      `[websiteBuilder] Collection "${collection.slug}" already has a field named "${richText.name}". The plugin needs this name for rich text block props.`,
    )
  }

  const views = collection.admin?.components?.views
  if (views?.edit?.root) {
    throw new Error(
      `[websiteBuilder] Collection "${collection.slug}" replaces the whole document view (admin.components.views.edit.root). The Builder tab cannot be added.`,
    )
  }
  // The "Builder" tab links to the full-screen view. Its own path (the old tab URL) redirects there.
  // Payload's edit view type mixes an index signature with known keys, so a literal never fits.
  const edit = {
    ...views?.edit,
    ...openInBuilderView(views?.edit, clientConfig),
    builder: {
      Component: BUILDER_REDIRECT_COMPONENT,
      path: '/builder',
      tab: { Component: BUILDER_TAB_COMPONENT },
    },
  } as EditViews
  return {
    ...collection,
    // The write gate refuses bulk updates (live/writeGate.ts): the list view does not offer them.
    // Publish and Unpublish come back through BULK_STATUS_COMPONENT, which saves each document by ID.
    disableBulkEdit: true,
    fields: [...fields, layoutField, generatedCssField, ...(richText ? [richText] : [])],
    // Payload's document lock stays on: it protects the other fields in the Edit view and the
    // settings drawer. The builder view never takes it; the plugin's own saves keep it.
    hooks: {
      ...collection.hooks,
      // One save at a time per document (live/writeGate.ts): the session's layout saves, the
      // settings drawer's autosave and the region fields endpoint never overwrite each other.
      beforeOperation: [...(collection.hooks?.beforeOperation ?? []), gate.beforeOperation, keepLockBeforeOperation({ collection: collection.slug })],
      afterOperation: [...(collection.hooks?.afterOperation ?? []), gate.afterOperation],
      afterError: [...(collection.hooks?.afterError ?? []), gate.afterError],
      beforeChange: [
        ...(collection.hooks?.beforeChange ?? []),
        layoutBeforeChange({ collection: collection.slug, field, cssField, blocks, css, sessions, bindings, ownFields, fieldRegistry, localization, formSync }),
        ...afterLayout,
      ],
      afterChange: [
        ...(collection.hooks?.afterChange ?? []),
        layoutAfterChange({ collection: collection.slug, sessions, writeGate: args.writeGate, props: { field, blocks, registry: fieldRegistry, localization } }),
      ],
    },
    admin: {
      ...collection.admin,
      // A Status column (Draft / Published) in the list, unless the app chose its own columns.
      ...(collection.versions && typeof collection.versions === 'object' && collection.versions.drafts && !collection.admin?.defaultColumns
        ? { defaultColumns: [collection.admin?.useAsTitle ?? 'id', '_status', 'updatedAt'] }
        : {}),
      components: {
        ...collection.admin?.components,
        beforeListTable: withBulkStatus(collection.admin?.components?.beforeListTable),
        // The builder's settings drawer must not show a second Publish (see settingsDrawer.tsx).
        // A collection with its own Publish button keeps it.
        edit: {
          ...collection.admin?.components?.edit,
          PublishButton: collection.admin?.components?.edit?.PublishButton ?? PUBLISH_BUTTON_COMPONENT,
        },
        views: { ...views, edit },
      },
    },
  }
}

/**
 * The builder on a collection whose builder field is its own Payload `blocks` field: the field
 * stays exactly as the collection declares it (place, editor, hooks, validation, access, versions),
 * and no other field holds the content. The builder adds the Builder tab and view, the write gate,
 * the stale-save check and the handover of saves from elsewhere to the live session.
 */
function addPayloadBlocksBuilder(collection: CollectionConfig, args: AddBuilderArgs, storage: PayloadBlocksStorage): CollectionConfig {
  const { field, clientConfig, sessions, ownFields = [] } = args
  const gate = args.writeGate.hooks(collection.slug)
  // The inspector edits rich text props with Payload's editor through a virtual field (no column).
  const richText = richTextSupportField(storage.blocks as BlockDefinition[], field)
  if (richText && collection.fields.some((f) => 'name' in f && f.name === richText.name)) {
    throw new Error(
      `[websiteBuilder] Collection "${collection.slug}" already has a field named "${richText.name}". The plugin needs this name for rich text block props.`,
    )
  }
  const views = collection.admin?.components?.views
  if (views?.edit?.root) {
    throw new Error(
      `[websiteBuilder] Collection "${collection.slug}" replaces the whole document view (admin.components.views.edit.root). The Builder tab cannot be added.`,
    )
  }
  const edit = {
    ...views?.edit,
    ...openInBuilderView(views?.edit, clientConfig),
    builder: { Component: BUILDER_REDIRECT_COMPONENT, path: '/builder', tab: { Component: BUILDER_TAB_COMPONENT } },
  } as EditViews
  // The builder view reads its config from here: a hidden virtual field, so the blocks field stays untouched.
  const configField: JSONField = {
    name: builderConfigFieldName(field),
    type: 'json',
    virtual: true,
    admin: { hidden: true, disableListColumn: true, disableListFilter: true, custom: { builder: clientConfig } },
  }
  const skip = [builderConfigFieldName(field), ...(richText ? [richText.name] : []), ...ownFields]
  return {
    ...collection,
    // The write gate refuses bulk updates (live/writeGate.ts): the list view does not offer them.
    // Publish and Unpublish come back through BULK_STATUS_COMPONENT, which saves each document by ID.
    disableBulkEdit: true,
    fields: [...collection.fields, configField, ...(richText ? [richText] : [])],
    hooks: {
      ...collection.hooks,
      beforeOperation: [...(collection.hooks?.beforeOperation ?? []), gate.beforeOperation, keepLockBeforeOperation({ collection: collection.slug })],
      afterOperation: [...(collection.hooks?.afterOperation ?? []), gate.afterOperation],
      afterError: [...(collection.hooks?.afterError ?? []), gate.afterError],
      beforeChange: [...(collection.hooks?.beforeChange ?? []), payloadBlocksBeforeChange({ collection: collection.slug, field, skip })],
      afterChange: [
        ...(collection.hooks?.afterChange ?? []),
        payloadBlocksAfterChange({ collection: collection.slug, field, sessions, writeGate: args.writeGate }),
      ],
    },
    admin: {
      ...collection.admin,
      ...(collection.versions && typeof collection.versions === 'object' && collection.versions.drafts && !collection.admin?.defaultColumns
        ? { defaultColumns: [collection.admin?.useAsTitle ?? 'id', '_status', 'updatedAt'] }
        : {}),
      components: {
        ...collection.admin?.components,
        beforeListTable: withBulkStatus(collection.admin?.components?.beforeListTable),
        edit: {
          ...collection.admin?.components?.edit,
          PublishButton: collection.admin?.components?.edit?.PublishButton ?? PUBLISH_BUTTON_COMPONENT,
        },
        views: { ...views, edit },
      },
    },
  }
}

/**
 * `editor.openInBuilder`: the default edit view becomes `DocumentEditView`, which opens a saved
 * document in the builder and otherwise renders Payload's own edit view. A collection with its own
 * default edit view keeps it.
 */
function openInBuilderView(edit: Record<string, unknown> | undefined, clientConfig: BuilderClientConfig): { default?: { Component: string } } {
  if (!clientConfig.editor.openInBuilder || edit?.default) return {}
  return { default: { Component: DOCUMENT_EDIT_VIEW_COMPONENT } }
}

/**
 * A block definition without the style controls a Payload blocks field cannot store. A block with
 * class keys (a form field's `cssClass` and `partClasses`) keeps the classes those keys store.
 */
function withoutStyles(def: BlockDefinition): BlockDefinition {
  const keys = def.payload?.classKeys
  const { defaultClassName: _defaultClassName, parts, ...rest } = def
  return {
    ...rest,
    ...(keys?.partClassName && parts ? { parts } : {}),
    ...(keys?.className && def.defaultClassName ? { defaultClassName: def.defaultClassName } : {}),
    styles: Boolean(keys?.className),
  }
}

/** Name of the hidden virtual field that carries the builder's config for a Payload blocks field. */
export function builderConfigFieldName(field: string): string {
  return `${field}Builder`
}

/** The error for a layout field name that a field of another type already uses. */
function wrongFieldTypeMessage(collection: string, field: string, type: string): string {
  const suggestion = field === 'builderLayout' ? 'builder' : 'builderLayout'
  const intro = `[websiteBuilder] Collection "${collection}" already has a "${type}" field named "${field}". The builder stores its layout in a "json" field.`
  if (type === 'blocks') {
    // The builder edits a top-level blocks field itself. Here the field is somewhere it cannot reach.
    return (
      `[websiteBuilder] Collection "${collection}" has a "blocks" field named "${field}" that is not at the top level (or in rows, collapsibles or unnamed tabs). ` +
      'Move it there, and the builder edits that field itself. See "Using existing Payload blocks" in the payload-canvas README.'
    )
  }
  return `${intro} Pick another name: websiteBuilder({ collections: { ${collection}: { field: '${suggestion}' } } }).`
}

/** The first richText field in a list of fields (at any depth) that matches `test`. */
function findRichText(fields: readonly Field[], test: (f: RichTextField) => boolean): RichTextField | undefined {
  for (const f of fields) {
    if (f.type === 'richText' && test(f)) return f
    const nested =
      f.type === 'tabs'
        ? f.tabs.flatMap((tab) => tab.fields)
        : f.type === 'blocks'
          ? (f.blocks ?? []).flatMap((b) => (typeof b === 'string' ? [] : b.fields))
          : 'fields' in f && Array.isArray(f.fields)
            ? f.fields
            : []
    const found = findRichText(nested, test)
    if (found) return found
  }
  return undefined
}

/**
 * A hidden, virtual richText field (no database column). The block inspector renders Payload's
 * Lexical editor through it (`RenderLexical` needs a real field config). It uses the editor of the
 * first block richText field that sets one, otherwise the app's default editor.
 * `undefined` when no block has a richText prop.
 */
function richTextSupportField(blocks: BlockDefinition[], layoutField: string): RichTextField | undefined {
  const all = blocks.flatMap((block) => block.fields)
  if (!findRichText(all, () => true)) return undefined
  const editor = findRichText(all, (f) => Boolean(f.editor))?.editor
  return {
    name: richTextFieldName(layoutField),
    type: 'richText',
    virtual: true,
    // Payload makes virtual fields read-only unless readOnly is explicitly false.
    admin: { hidden: true, readOnly: false },
    ...(editor ? { editor } : {}),
  }
}

/**
 * Finds a field by name at the data top level: directly, or inside rows, collapsibles and
 * unnamed tabs. Returns the field list without it.
 */
function takeField(fields: Field[], name: string): { fields: Field[]; found?: Field } {
  let found: Field | undefined
  const walk = (list: Field[]): Field[] =>
    list.flatMap((f): Field[] => {
      if (found) return [f]
      if ('name' in f && f.name === name) {
        found = f
        return []
      }
      if (f.type === 'row' || f.type === 'collapsible') return [{ ...f, fields: walk(f.fields) }]
      if (f.type === 'tabs') {
        return [{ ...f, tabs: f.tabs.map((tab) => ('name' in tab && tab.name ? tab : { ...tab, fields: walk(tab.fields) })) }]
      }
      return [f]
    })
  const result = walk(fields)
  return { fields: found ? result : fields, found }
}
