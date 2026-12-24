// Reads the options against the site's config, once at startup: which collections, blocks, templates,
// forms, classes, … the builder has. Every mistake in the options is refused here, with what to
// change. `websiteBuilder()` (index.ts) then writes the Payload config from the result.

import type { CollectionConfig, Config } from 'payload'

import { resolveAbTests, withAbTestBlocks } from '../abtests'
import { AI_PATH } from '../ai/endpoint'
import { createImageService } from '../ai/images/service'
import { aiSettingsRuntime, DEFAULT_AI_SETTINGS_SLUG } from '../ai/settings'
import type { AiOptions } from '../ai/types'
import { defaultBlocks } from '../blocks'
import { resolveClasses } from '../classes'
import { resolveComments } from '../comments'
import { bindingRelations, DEFAULT_TEMPLATES_SLUG, DOCUMENT_TEMPLATE_FIELD, TEMPLATE_TARGET_FIELD } from '../core/bindings'
import { checkSectionVariants, cssFieldName, richTextFieldName, sectionsWithDefaultClassNames } from '../core/blocks'
import { blocksWithBuilderConditions } from '../core/conditions'
import { captureFieldSemantics } from '../core/fieldSemantics'
import { localeSettingsOf } from '../core/locale'
import { decodePayloadBlocks, payloadBlocksStorage, type PayloadBlocksStorage } from '../core/payloadBlocks'
import { resolveRegions } from '../core/regions'
import type { BlockDefinition, LocaleSettings, RegionConfig, TemplatesClientConfig } from '../core/types'
import { FORM_BLOCK, FORM_SLOT, withPageForms } from '../forms/pageForms'
import { defaultLiveRuntime, type BuilderCollectionServer, type BuilderServerConfig } from '../live'
import { defaultWriteGate } from '../live/writeGate'
import { DEFAULT_THEME_SLUG, resolveDarkSelectors, THEME_PATH, type ThemeServerConfig } from '../theme/config'
import { builderConfigFieldName, takeField } from './collection'
import { withFormIntegrations } from './formIntegrations'
import { resolveForms, type ResolvedForms } from './forms'
import { formLiveCheck, formSourceField, type SourceField } from './formsSync'
import type { BindingCheck } from './hook'
import { toJsonSafe } from './jsonSafe'
import { collectionLabel } from './labels'
import { listableCollections, prepareBlocks } from './listCollections'
import { resolveCssOptions, type BuilderCollectionOptions, type WebsiteBuilderOptions } from './options'
import { resolveReferences } from './references'
import { DEFAULT_SAVED_SECTIONS_SLUG, savedSectionsCollection, SECTION_LAYOUT_FIELD, type SavedSectionsServerConfig } from './sections'
import { withSectionUsedIn } from './sectionsUsedIn'
import { bindingSources, documentTemplateField, hasFieldNamed, TEMPLATE_LAYOUT_FIELD, templatesCollection } from './templates'

type ByCollection<T> = Record<string, T>

const fieldOf = (options: BuilderCollectionOptions): string => options.field ?? 'layout'

const known = (collections: readonly CollectionConfig[]): string => `Known collections: ${collections.map((c) => c.slug).join(', ')}.`

/** `make(options, slug)` for every collection; `undefined` leaves one out. */
function eachCollection<T>(collections: ByCollection<BuilderCollectionOptions>, make: (options: BuilderCollectionOptions, slug: string) => T | undefined): ByCollection<T> {
  const out: ByCollection<T> = {}
  for (const [slug, options] of Object.entries(collections)) {
    const value = make(options, slug)
    if (value !== undefined) out[slug] = value
  }
  return out
}

/** The theme: a global with design tokens, rendered by ThemeStyle (`payload-canvas/react/server`) and the canvas. */
function resolveTheme(option: WebsiteBuilderOptions['theme'], config: Config, apiRoute: string): ThemeServerConfig | null {
  if (option === false) return null
  const slug = option?.slug ?? DEFAULT_THEME_SLUG
  if ((config.globals ?? []).some((g) => g.slug === slug)) {
    throw new Error(
      `[websiteBuilder] A global named "${slug}" already exists. Remove it (the plugin adds the theme global), set \`theme.slug\` to another name, or set \`theme: false\`.`,
    )
  }
  return {
    slug,
    cacheTag: option?.cacheTag ?? slug,
    endpoint: `${apiRoute}${THEME_PATH}`,
    // Checked at startup; left out for the default `.dark`.
    ...(option?.darkSelector !== undefined ? { darkSelector: resolveDarkSelectors(option.darkSelector) } : {}),
  }
}

/** The collections with the templates collection and each target's `template` field. */
function withTemplates(collections: CollectionConfig[], source: readonly CollectionConfig[], targets: readonly string[], slug: string, options: WebsiteBuilderOptions['templates']): CollectionConfig[] {
  if (source.some((c) => c.slug === slug)) {
    throw new Error(`[websiteBuilder] A collection named "${slug}" already exists. Set \`templates.slug\` to another name.`)
  }
  for (const target of targets) {
    if (hasFieldNamed(source.find((c) => c.slug === target)?.fields ?? [], DOCUMENT_TEMPLATE_FIELD)) {
      throw new Error(
        `[websiteBuilder] Collection "${target}" already has a field named "${DOCUMENT_TEMPLATE_FIELD}". The plugin needs this name for the document's template.`,
      )
    }
  }
  return [
    ...collections.map((c) => (targets.includes(c.slug) ? { ...c, fields: [...c.fields, documentTemplateField(c.slug, slug)] } : c)),
    templatesCollection({
      slug,
      targets: [...targets],
      targetLabels: Object.fromEntries(source.filter((c) => targets.includes(c.slug)).map((c) => [c.slug, collectionLabel(c)])),
      hooks: options?.hooks,
      admin: options?.admin,
    }),
  ]
}

function checkBlockTypes(types: readonly BlockDefinition[], forms: boolean) {
  const seen = new Set<string>()
  const duplicate = types.find((b) => seen.size === seen.add(b.type).size)
  if (!duplicate) return
  if (duplicate.type === FORM_BLOCK && forms) {
    throw new Error(
      `[websiteBuilder] Two blocks have the type "${FORM_BLOCK}". With \`forms\` on, the Form block of formBlocks() takes this type. Rename your own "${FORM_BLOCK}" block, or remove it: layouts whose "${FORM_BLOCK}" block stores the form's id in \`props.form\` open as the Form block in "Use a saved form" mode. See "A site block with the type form" in the docs.`,
    )
  }
  throw new Error(
    `[websiteBuilder] Two blocks have the type "${duplicate.type}". Every block type must be unique. For blocks made with fromPayloadBlocks(), set \`prefix\` (for example \`prefix: 'site'\` makes "${duplicate.type}" "site${duplicate.type.charAt(0).toUpperCase()}${duplicate.type.slice(1)}").`,
  )
}

function checkLegacyFields(listed: ByCollection<BuilderCollectionOptions>, source: readonly CollectionConfig[]) {
  for (const [slug, options] of Object.entries(listed)) {
    const fields = source.find((c) => c.slug === slug)?.fields ?? []
    for (const name of options.legacyFields ?? []) {
      const own = name === fieldOf(options)
      if (!own && hasFieldNamed(fields, name)) continue
      throw new Error(
        `[websiteBuilder] \`legacyFields\` of "${slug}" names "${name}", which is ${own ? 'the builder field itself' : 'not a field of the collection'}. List the old fields the builder replaced.`,
      )
    }
  }
}

/** How a builder field that is the collection's own Payload blocks field is stored: it stays the source of truth. */
function blocksStorage(slug: string, options: BuilderCollectionOptions, source: CollectionConfig | undefined, definitions: BlockDefinition[]): PayloadBlocksStorage | undefined {
  const field = fieldOf(options)
  const found = source ? takeField(source.fields, field).found : undefined
  if (found?.type !== 'blocks') return undefined
  if (options.templates) {
    throw new Error(
      `[websiteBuilder] "${slug}.${field}" is a Payload blocks field, and templates hold builder JSON layouts. Leave out \`templates\` for "${slug}", or use a json field.`,
    )
  }
  const { blocks = [], blockReferences = [] } = found as { blocks?: Array<string | { slug: string }>; blockReferences?: Array<string | { slug: string }> }
  const slugs = [...blocks, ...blockReferences].map((b) => (typeof b === 'string' ? b : b.slug))
  return payloadBlocksStorage([...new Set(slugs)], definitions, `"${slug}.${field}"`)
}

/** The assistant and image generation: the global for API keys, and one image service (one hourly limit) for the assistant, the editor and MCP. */
function resolveAi(options: AiOptions | undefined, config: Config, apiRoute: string) {
  if (!options) return null
  const settingsOptions = options.settings === false ? null : (options.settings ?? {})
  const settings = settingsOptions ? aiSettingsRuntime(options, settingsOptions, `${apiRoute}${AI_PATH}`) : null
  if (settings && (config.globals ?? []).some((g) => g.slug === settings.slug)) {
    throw new Error(
      `[websiteBuilder] A global named "${settings.slug}" already exists. Set \`ai.settings.slug\` to another name, or set \`ai.settings: false\`. (Default slug: "${DEFAULT_AI_SETTINGS_SLUG}".)`,
    )
  }
  const images = createImageService(options, { resolveKey: settings ? (payload) => settings.keyFor(payload, 'images') : null })
  return { options, settingsOptions, settings, images }
}

export type ResolvedBuilder = ReturnType<typeof resolveBuilder>

export function resolveBuilder(incoming: Config, options: WebsiteBuilderOptions) {
  // Form integrations add a field, a global and the delivery log, before the forms are read below.
  const { config, globalSlug: formIntegrationsSlug } = withFormIntegrations(incoming, options.forms)
  // First: without the CSS entry nothing in the builder works.
  const css = resolveCssOptions(options.css)
  const apiRoute = config.routes?.api ?? '/api'
  const source = config.collections ?? []

  // The form builder: the forms collection joins the builder collections, with its own blocks.
  const forms: ResolvedForms | null = resolveForms(options.forms, source, options.collections)
  const listed: ByCollection<BuilderCollectionOptions> = forms ? { ...options.collections, [forms.slug]: forms.collection } : options.collections
  for (const slug of Object.keys(listed)) {
    if (!source.some((c) => c.slug === slug)) throw new Error(`[websiteBuilder] Collection "${slug}" does not exist. ${known(source)}`)
  }
  const theme = resolveTheme(options.theme, config, apiRoute)
  for (const slug of options.listCollections ?? []) {
    if (!source.some((c) => c.slug === slug)) throw new Error(`[websiteBuilder] \`listCollections\` names "${slug}", which is not a collection. ${known(source)}`)
  }

  // Forms on pages: the app lists a Form block (`formBlocks()`), and each form remembers its block.
  const pageForms = forms && options.blocks?.some((b) => b.type === FORM_BLOCK && b.slots?.[FORM_SLOT]) ? forms : null
  let collections = pageForms ? source.map((c) => (c.slug === pageForms.slug ? { ...c, fields: [...c.fields, formSourceField()] } : c)) : source
  const builderOptions: ByCollection<BuilderCollectionOptions> = { ...listed }

  // Templates: a collection of layouts for the template-enabled collections.
  const targets = Object.keys(listed).filter((slug) => listed[slug]!.templates)
  const templatesSlug = options.templates?.slug ?? DEFAULT_TEMPLATES_SLUG
  if (targets.length > 0) {
    collections = withTemplates(collections, source, targets, templatesSlug, options.templates)
    builderOptions[templatesSlug] = {
      field: TEMPLATE_LAYOUT_FIELD,
      ...(options.templates?.localization === false ? { localization: false } : {}),
      ...(options.templates?.frame ? { frame: true } : {}),
    }
  }

  // ---- blocks and sections ------------------------------------------------

  const withUrl = new Set(Object.keys(listed).filter((slug) => listed[slug]!.url))
  // The collections the collection list block can show: with a `url`, then `listCollections`.
  const listable = listableCollections(listed, options.listCollections)
  const savedSections: SavedSectionsServerConfig | null = options.savedSections === false ? null : { slug: options.savedSections?.slug ?? DEFAULT_SAVED_SECTIONS_SLUG }
  // A/B tests: their blocks join the list (or leave it, with `abTests: false`).
  const abTests = resolveAbTests(options.abTests, { apiRoute, collections, linkCollections: [...withUrl] })
  // Inline blocks (`inline: true`) may sit in a link: they join its `allow` list. With saved
  // sections on, the live saved section block (`sectionRef`) joins the list, pointed at their collection.
  const prepared = prepareBlocks(withAbTestBlocks(options.blocks ?? defaultBlocks(), abTests?.server ?? null), listable, savedSections?.slug ?? null)
  // Simple `admin.condition` functions of block fields become JSON rules, so the inspector shows
  // and hides those fields (the functions do not survive toJsonSafe). Every server check uses the
  // same list, so a field the inspector hides is not required there either. Others are listed at startup.
  const unsupportedConditions = new Set<string>()
  const noteCondition = (block: string, field: string) => unsupportedConditions.add(`${block}.${field}`)
  // Converted before the page versions are made from them, so both share the same field objects.
  const formFieldBlocks = forms ? blocksWithBuilderConditions(forms.blocks, noteCondition) : []
  // Forms on pages: the Form block gets the forms collection's settings, and its field blocks join the list.
  const blocks = blocksWithBuilderConditions(
    pageForms ? withPageForms(prepared, { fields: formFieldBlocks, settings: pageForms.settingsFields, collection: pageForms.slug }) : prepared,
    noteCondition,
  )
  // Variants stay under their section (core/sections.ts): one library card, a switch on the canvas.
  const appSections = options.sections ?? []
  checkSectionVariants(appSections)
  // A section block without a className gets its type's default classes (JSON layouts only).
  const sections = sectionsWithDefaultClassNames(appSections, blocks)
  // With forms on pages the field blocks are in `blocks` already.
  checkBlockTypes(pageForms ? blocks : [...blocks, ...formFieldBlocks], forms !== null)
  // The props' validate, hooks and access, read now: Payload's config sanitizing later adds its
  // default validators and editor hooks to the same field objects (core/fieldSemantics.ts).
  const fieldRegistry = captureFieldSemantics(blocks)

  // ---- collections --------------------------------------------------------

  checkLegacyFields(listed, source)
  // The form's field blocks are its own (first: the page versions go only inside a Form block).
  const storages = eachCollection(listed, (o, slug) =>
    blocksStorage(slug, o, source.find((c) => c.slug === slug), slug === forms?.slug ? [...formFieldBlocks, ...blocks] : blocks),
  )
  if (savedSections) {
    if (collections.some((c) => c.slug === savedSections.slug)) {
      throw new Error(
        `[websiteBuilder] A collection named "${savedSections.slug}" already exists. Set \`savedSections.slug\` to another name, or \`savedSections: false\`.`,
      )
    }
    collections = [...collections, withSectionUsedIn(savedSectionsCollection({ slug: savedSections.slug, blocks, options: options.savedSections || undefined }))]
    // The full-screen builder edits saved sections like pages (no drafts: changes save at once).
    builderOptions[savedSections.slug] = { field: SECTION_LAYOUT_FIELD }
  }
  // Forms on pages: a new submission to a form built on a page or a saved section needs that
  // page or section to still show the form (formLiveCheck), before the app's own checks.
  if (pageForms?.submissions) {
    const sourceField = (slug: string): SourceField | null => {
      if (slug === savedSections?.slug) return { field: 'blocks', blocks: 'list' }
      const own = builderOptions[slug]
      return own && slug !== pageForms.slug ? { field: fieldOf(own), blocks: 'layout' } : null
    }
    const check = formLiveCheck({ forms: pageForms.slug, sourceField })
    collections = collections.map((c) =>
      c.slug === pageForms.submissions ? { ...c, hooks: { ...c.hooks, beforeValidate: [check, ...(c.hooks?.beforeValidate ?? [])] } } : c,
    )
  }
  // References: which media and documents each layout uses ("Used in", delete protection).
  const references = resolveReferences({
    options: options.references,
    collections,
    blocks,
    // Live saved sections (sectionRef): the section lists the pages that show it, and stays while one does.
    ...(savedSections ? { shared: [savedSections.slug] } : {}),
    sources: eachCollection(builderOptions, (o, slug) => {
      if (slug === forms?.slug) return undefined
      if (slug === savedSections?.slug) return { layout: 'blocks', blocksOnly: true }
      const storage = storages[slug]
      if (!storage) return { layout: fieldOf(o) }
      // The references index follows the blocks field itself (no copy of the content).
      const decode = (value: unknown) => {
        const result = decodePayloadBlocks(value, storage)
        return result.ok ? result.layout : undefined
      }
      return { layout: fieldOf(o), decode }
    }),
  })
  /** The plugin's own fields next to a layout field. */
  const pluginFields = (field: string) => [field, cssFieldName(field), richTextFieldName(field), DOCUMENT_TEMPLATE_FIELD, ...(references ? [references.field] : [])]
  // Page regions: document fields outside the layout that the builder shows and edits.
  const regions: ByCollection<RegionConfig[]> = eachCollection(listed, (o, slug) => {
    if (!o.regions) return undefined
    if (!Array.isArray(o.regions)) throw new Error(`[websiteBuilder] \`regions\` of "${slug}" must be a list.`)
    if (o.regions.length === 0) return undefined
    return resolveRegions(slug, source.find((c) => c.slug === slug)?.fields ?? [], o.regions, { fields: new Set(pluginFields(fieldOf(o))), legacy: new Set(o.legacyFields ?? []) })
  })
  // Editable classes: a collection, a hidden global with the compiled stylesheet, endpoints.
  const classes = resolveClasses(options.classes, { apiRoute, css, blocks, collections, globals: config.globals ?? [] })
  // Comments on the canvas: a collection the editor reads and writes over REST.
  const comments = resolveComments(options.comments, { collections, userSlug: config.admin?.user ?? 'users' })

  // Payload's locales. Each builder collection uses them unless it sets `localization: false`.
  const locales = localeSettingsOf(config.localization)
  const localizationOf = (slug: string): LocaleSettings | null => {
    // A Payload blocks field: the builder edits the default locale; Payload's editor the others.
    if (storages[slug]) return null
    const option = builderOptions[slug]?.localization
    if (option !== undefined && option !== false && option !== 'props') {
      throw new Error(`[websiteBuilder] \`localization\` of "${slug}" must be 'props' or false. A separate layout per locale is not supported yet.`)
    }
    return option === false ? null : locales
  }

  // ---- what the server and the editor read --------------------------------

  const upgrades = blocks.some((def) => def.upgrade)
  const server: BuilderServerConfig = {
    collections: eachCollection(
      builderOptions,
      (o, slug): BuilderCollectionServer => ({
        field: fieldOf(o),
        ...(o.url ? { url: o.url } : {}),
        ...(o.legacyFields?.length ? { legacyFields: o.legacyFields } : {}),
        localization: localizationOf(slug),
        ...(regions[slug] ? { regions: regions[slug] } : {}),
        ...(o.frame ? { frame: true } : {}),
        ...(storages[slug] ? { payloadBlocks: storages[slug] } : upgrades ? { blocks } : {}),
      }),
    ),
    templates: targets.length > 0 ? templatesSlug : null,
    // The block list the plugin checks against (with forms on pages completed), for the MCP tools.
    blocks,
    ...(pageForms ? { pageForms: { collection: pageForms.slug, settings: pageForms.settings } } : {}),
  }
  // Bindable fields of every template target and every collection the list block can show.
  // The plugin's own fields are left out: hidden fields count as bindable, so they are named here.
  const templates: TemplatesClientConfig | null =
    targets.length > 0
      ? {
          collection: templatesSlug,
          sources: bindingSources({
            collections: collections.filter((c) => c.slug !== templatesSlug),
            slugs: [...new Set([...targets, ...listable])],
            skip: eachCollection(builderOptions, (o) => new Set([...pluginFields(fieldOf(o)), builderConfigFieldName(fieldOf(o))])),
            withUrl,
          }),
        }
      : null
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

  return {
    options,
    config,
    css,
    apiRoute,
    live: defaultLiveRuntime(),
    writeGate: defaultWriteGate(),
    /** Every collection of the site, with the plugin's own next to them. */
    collections,
    /** The builder's collections by slug, the templates, forms and saved sections too. */
    builderOptions,
    /** Collections whose builder field is their own Payload blocks field. */
    storages,
    regions,
    localizationOf,
    blocks,
    sections,
    appSections,
    fieldRegistry,
    unsupportedConditions,
    theme,
    targets,
    templatesSlug,
    templates,
    bindingCheck,
    savedSections,
    forms,
    /** The same forms when they can also be built on pages. */
    pageForms,
    formFieldBlocks,
    formIntegrationsSlug,
    references,
    classes,
    comments,
    abTests,
    ai: resolveAi(options.ai, config, apiRoute),
    server,
    client: {
      // The block fields carry their conditions as JSON rules already (above).
      blocks: toJsonSafe(blocks),
      templates: templates ? toJsonSafe(templates) : null,
      // Relationship targets of every collection, so the canvas resolves `<path>.$url` bindings.
      relations: bindingRelations(collections),
    },
  }
}
