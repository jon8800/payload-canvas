// One collection of the site with everything the builder adds to it: the layout field and its hooks,
// what the editor needs to know, forms, classes, A/B tests and references.

import type { CollectionConfig } from 'payload'

import { aiClientConfig } from '../ai/config'
import { AI_PATH } from '../ai/endpoint'
import { withBuilderConditions } from '../core/conditions'
import { payloadBlocksProblems } from '../core/payloadBlocks'
import { sectionsThatFit } from '../core/sections'
import type { BuilderClientConfig, EditorOptions } from '../core/types'
import { LIVE_PATH } from '../live'
import { addBuilder, withFormSyncHooks, withoutStyles } from './collection'
import { pageFormSync } from './formsSync'
import { toJsonSafe } from './jsonSafe'
import { addReferences } from './references'
import type { ResolvedBuilder } from './resolve'
import { syncSectionBlocks } from './sectionsBuilder'
import { CANVAS_CSS_PATH, STYLE_TOKENS_PATH } from './styleEndpoints'
import { requireBlocksForDefault } from './templates'

const EDITOR_DEFAULTS: Required<Omit<EditorOptions, 'canEditDesign'>> = { dragMode: 'indicator', dropOutlines: true, openInBuilder: false, checkBeforePublish: true }

/** What the editor of a collection gets, as plain data. */
function clientConfigOf(slug: string, field: string, b: ResolvedBuilder): BuilderClientConfig {
  const { apiRoute, forms, theme, client } = b
  const storage = b.storages[slug]
  const regions = b.regions[slug]
  const { sections: hasSections, frame } = b.builderOptions[slug]!
  const { dragMode, dropOutlines, openInBuilder, checkBeforePublish } = b.options.editor ?? {}
  // Only sections the field can store as they are.
  const sections = storage ? sectionsThatFit(b.appSections, (list) => payloadBlocksProblems({ version: 1, blocks: list }, storage).length === 0) : b.sections
  return {
    collection: slug,
    field,
    // A Payload blocks field offers its own block types only.
    // Its blocks have no style controls there: a Payload block stores no classes or animations,
    // also when the definition turns styles on for the builder's JSON layouts. Blocks with
    // class keys (form fields) keep their classes.
    blocks: storage ? toJsonSafe(storage.blocks.map(withoutStyles)) : client.blocks,
    canvasPath: b.options.canvasPath ?? '/builder-canvas',
    cssEndpoint: `${apiRoute}${CANVAS_CSS_PATH}`,
    tokensEndpoint: `${apiRoute}${STYLE_TOKENS_PATH}`,
    sections: hasSections === false ? [] : sections,
    liveEndpoint: `${apiRoute}${LIVE_PATH}`,
    templates: client.templates,
    ai: b.ai ? aiClientConfig(b.ai.options, `${apiRoute}${AI_PATH}`) : null,
    savedSections: b.savedSections && hasSections !== false ? { collection: b.savedSections.slug } : null,
    themeEndpoint: theme ? theme.endpoint : null,
    ...(theme ? { themeSlug: theme.slug } : {}),
    // A Payload blocks field stores no classes.
    classes: b.classes && !storage ? b.classes.client : null,
    comments: b.comments ? b.comments.client : null,
    // A Payload blocks field has no place for the test blocks; a form's fields are not tested.
    abTests: b.abTests && !storage ? b.abTests.client : null,
    editor: {
      dragMode: dragMode ?? EDITOR_DEFAULTS.dragMode,
      dropOutlines: dropOutlines ?? EDITOR_DEFAULTS.dropOutlines,
      openInBuilder: openInBuilder ?? EDITOR_DEFAULTS.openInBuilder,
      checkBeforePublish: checkBeforePublish ?? EDITOR_DEFAULTS.checkBeforePublish,
    },
    validateTypes: [...b.fieldRegistry.types('validate')],
    localization: b.localizationOf(slug),
    // Simple `admin.condition` functions become JSON rules, so the inspector can show and hide panel fields.
    ...(regions ? { regions: toJsonSafe(regions.map((r) => ({ ...r, fields: r.fields.map((f) => ({ ...f, field: withBuilderConditions(f.field) })) }))) } : {}),
    ...(frame ? { frame: true } : {}),
    ...(storage ? { storage: 'payload-blocks' as const, payloadRootTypes: [...storage.rootTypes] } : {}),
    ...(Object.keys(client.relations).length > 0 ? { relations: client.relations } : {}),
    ...(forms ? { forms: { collection: forms.slug, submissions: forms.submissions } } : {}),
  }
}

export function builderCollection(collection: CollectionConfig, b: ResolvedBuilder): CollectionConfig {
  const { slug } = collection
  const { references, pageForms } = b
  const own = b.builderOptions[slug]
  if (!own) return references ? addReferences(collection, references) : collection
  const field = own.field ?? 'layout'
  const storage = b.storages[slug]
  const isSections = slug === b.savedSections?.slug
  const isTemplates = slug === b.templatesSlug && b.targets.length > 0
  const formSync = pageForms && !storage ? pageFormSync({ collection: slug, layoutField: field, forms: pageForms.slug, settings: pageForms.settings }) : null

  let built = addBuilder(collection, {
    field,
    clientConfig: clientConfigOf(slug, field, b),
    blocks: b.blocks,
    css: b.css,
    sessions: b.live.sessions,
    bindings: b.bindingCheck(slug),
    // Runs after the layout hook, so it sees the live session's layout.
    afterLayout: isTemplates ? [requireBlocksForDefault] : isSections ? [syncSectionBlocks] : [],
    // A saved section's `blocks` follow its layout, which the live session protects.
    ownFields: [...(references ? [references.field] : []), ...(isSections ? ['blocks'] : [])],
    fieldRegistry: b.fieldRegistry,
    localization: b.localizationOf(slug),
    writeGate: b.writeGate,
    payloadBlocks: storage,
    // Forms on pages are written to the forms collection on publish. Saved sections write theirs
    // from their `blocks`, after those are set (withFormSyncHooks).
    ...(formSync && !isSections ? { formSync } : {}),
  })
  // The order of the hooks matters from here on.
  // A new document has no id in the save hook: its forms are written after the create.
  if (formSync) built = withFormSyncHooks(built, { collection: slug, field, isSections, formSync })
  if (!storage) {
    // Publishing a page publishes the classes it uses that have unpublished changes.
    if (b.classes) built = b.classes.withPublish(built, field)
    // The list of A/B tests follows the pages.
    if (b.abTests) built = b.abTests.withSync(built, field)
  }
  // Last, so the references follow the layout the session guard put in.
  return references ? addReferences(built, references) : built
}
