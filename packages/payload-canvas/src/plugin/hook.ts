import { createHash } from 'node:crypto'
import {
  APIError,
  getLatestCollectionVersion,
  ValidationError,
  type CollectionAfterChangeHook,
  type CollectionBeforeChangeHook,
  type CollectionBeforeOperationHook,
  type FieldHook,
  type Payload,
  type PayloadRequest,
  type SanitizedCollectionConfig,
} from 'payload'
import { validateBindings, withoutBoundRequired } from '../core/bindings'
import { richTextFieldName } from '../core/blocks'
import { collectClasses } from '../core/classes'
import { contentModeProblem } from '../core/contentMode'
import { enforcePropAccess, filterUnreadableProps, hasPropAccess } from '../core/fieldAccess'
import { hasPropHooks, runPropHooks, type FieldRunContext } from '../core/fieldHooks'
import { sameJson, type FieldRegistry } from '../core/fieldSemantics'
import { runPropValidators } from '../core/fieldValidate'
import { describeLayoutErrors } from '../core/issues'
import { hasLocaleValues, knownLocale, mergeLocaleView, resolveLayoutLocale, type FallbackLocale } from '../core/locale'
import { isPlainObject, normalizeLayout } from '../core/tree'
import { EMPTY_LAYOUT, type BindingField, type BlockDefinition, type Layout, type LocaleSettings } from '../core/types'
import { isBlockingError, isLayoutWarning, validateLayout, type LayoutError } from '../core/validate'
import { compileClasses, cssSourceText, type CssOptions } from '../css'
import { withoutClassNames } from '../classes/shared'
import { classNamesFor } from '../classes/sheet'
import { withThemeVariables } from '../theme/server'
import {
  changedFieldsOf,
  checkStaleSave,
  defaultFieldClock,
  defaultFieldHistory,
  defaultSettingsLocks,
  KEEP_LOCK_CONTEXT,
  keepNewerField,
  recordFieldChanges,
  rememberLocks,
  restoreLocks,
  staleSaveErrors,
  staleSaveMessage,
  topFieldLabel,
  type FieldClock,
  type FieldHistory,
  type LockPayload,
  type SettingsLocks,
} from '../live/fieldsGuard'
import { canEditDesign } from '../live/contentMode'
import type { SessionManager } from '../live/session'
import { defaultWriteGate, writeKey, type WriteGate } from '../live/writeGate'

/** Value of the generated CSS field. */
export type GeneratedCss = { hash: string; css: string }

/** Bindable fields per collection, and the collection a document's own bindings read. */
export type BindingCheck = {
  sources: Record<string, readonly BindingField[]>
  /** The collection the layout's root bindings read (a template's target), or null. */
  collectionOf: (doc: Record<string, unknown>) => string | null
}

type HookOptions = {
  collection: string
  field: string
  cssField: string
  blocks: BlockDefinition[]
  css: CssOptions
  /** The live document sessions. While one is open, it owns the layout (see the guard below). */
  sessions?: SessionManager
  /** Checks bindings against the data model (when templates are on). */
  bindings?: BindingCheck
  /** Who changed which field last (the stale-save check). Default: the process-wide clock. */
  fieldClock?: FieldClock
  /** More server-owned fields (e.g. the references field) the stale-save check leaves out. */
  ownFields?: readonly string[]
  /** The `validate`, `hooks` and `access` of block props (captureFieldSemantics). */
  fieldRegistry?: FieldRegistry
  /** The locales of localized props. Null or left out: the layout is not localized. */
  localization?: LocaleSettings | null
  /**
   * Forms on pages: writes each "Build here" Form block to the forms collection and returns the
   * layout with the form ids. Runs when the document is published (collections with drafts) or
   * saved (without drafts), after the layout passed its checks. Its changes reach open editors
   * like the props' hook changes.
   */
  formSync?: FormSync
}

/** See `HookOptions.formSync`. Returns the same layout when nothing changed. */
export type FormSync = (
  layout: Layout,
  /** `create`: the document was just created (`formSyncAfterCreate`): no block takes over an existing form. */
  args: { req: PayloadRequest; id: string | number; data: Record<string, unknown>; originalDoc: Record<string, unknown> | undefined; create?: boolean },
) => Promise<Layout>

/** `context` flag of the session's own draft saves. */
export const SESSION_SAVE_CONTEXT = 'builderSession'
/**
 * `context` flag of saves that must store exactly the layout they send (for example when the
 * plugin clears another template's "Default" flag). The session guard leaves them alone.
 */
export const KEEP_LAYOUT_CONTEXT = 'builderKeepLayout'
/**
 * `context` key where the guard records the session seq it wrote, per document (`docEntry`).
 * Saves that a hook runs with the same `req` (another template's "Default" flag) share the
 * request's `context`: one document's seq must never mark another document's session as saved.
 */
export const GUARD_SEQ_CONTEXT = 'builderSessionSeq'
/** `context` key where the guard records the id of the session it read, per document (`docEntry`). */
export const GUARD_SESSION_CONTEXT = 'builderSessionId'
/**
 * `context` key where the save hook puts the layout before and after the prop hooks
 * (`{ input, output }`), when the hooks changed a value, per document (`docEntry`). The live
 * session reads it after its save and sends the changed values to every editor (session.ts,
 * `adoptSaved`).
 */
export const HOOK_CHANGES_CONTEXT = 'builderHookChanges'

/** The entry of `collection`/`id` in a per-document `context` value (GUARD_SEQ_CONTEXT, HOOK_CHANGES_CONTEXT). */
export function docEntry(context: Record<string, unknown> | undefined, name: string, collection: string, id: unknown): unknown {
  const entries = context?.[name]
  return isPlainObject(entries) && (typeof id === 'string' || typeof id === 'number') ? entries[writeKey(collection, id)] : undefined
}

/**
 * Sets (or with `undefined`, removes) the entry of `collection`/`id`. A new object each time: the
 * copies of the context that nested saves made keep their own entries.
 */
export function setDocEntry(context: Record<string, unknown> | undefined, name: string, collection: string, id: string | number, value: unknown) {
  if (!context) return
  const entries = isPlainObject(context[name]) ? (context[name] as Record<string, unknown>) : {}
  const key = writeKey(collection, id)
  if (value === undefined && !(key in entries)) return
  const { [key]: _old, ...rest } = entries
  context[name] = value === undefined ? rest : { ...rest, [key]: value }
}

/** The session seq the guard wrote into this save of `collection`/`id`, or undefined. */
export function guardSeqOf(context: Record<string, unknown> | undefined, collection: string, id: unknown): number | undefined {
  const seq = docEntry(context, GUARD_SEQ_CONTEXT, collection, id)
  return typeof seq === 'number' ? seq : undefined
}
/**
 * `context` key where the layout field's `beforeValidate` hook records the operation's
 * `overrideAccess` (collection hooks do not get it). Field access applies only when it is false.
 */
const OVERRIDE_ACCESS_CONTEXT = 'builderOverrideAccess'
/**
 * `context` flag for the plugin's own reads that feed a save (Revert, Restore): the layout field's
 * `afterRead` hook returns the stored layout, without prop hooks and without removing props the
 * user may not read.
 */
export const RAW_LAYOUT_CONTEXT = 'builderRawLayout'
/**
 * `context` flag for reads that need every locale (the live session's load): the layout field's
 * `afterRead` hook returns the stored form with `locales`, instead of one locale's view. Prop
 * hooks and read access still apply, to every locale's values.
 */
export const ALL_LOCALES_CONTEXT = 'builderAllLocales'
/**
 * `context` flag of saves that send the stored form of the layout (Revert, Restore): no locale
 * merge, even when the layout has no translations left.
 */
export const STORED_LAYOUT_CONTEXT = 'builderStoredLayout'

/**
 * The stored layout of a document, with every locale: the latest version as the database holds
 * it. Payload gives the save hook `originalDoc` read in the request's locale (one locale's view),
 * so localized collections read the stored form here (one query per save).
 */
export async function storedLayout(req: PayloadRequest, collection: SanitizedCollectionConfig, id: string | number, field: string): Promise<Layout | null> {
  try {
    const doc = (await getLatestCollectionVersion({
      id,
      config: collection,
      payload: req.payload,
      query: { collection: collection.slug, where: { id: { equals: id } } } as never,
      req,
    })) as Record<string, unknown> | undefined
    return isPlainObject(doc?.[field]) ? normalizeLayout(doc[field]) : null
  } catch {
    return null
  }
}

/** The request's locale when it names one (not "all"), with the request's fallback. */
function requestLocale(req: unknown, settings: LocaleSettings): { locale: string; fallback: FallbackLocale } | null {
  const r = req as { locale?: unknown; fallbackLocale?: unknown } | undefined
  const locale = typeof r?.locale === 'string' ? r.locale : null
  if (!locale || locale === 'all' || locale === '*') return null
  const fallback = r?.fallbackLocale
  return {
    locale: knownLocale(settings, locale),
    fallback: typeof fallback === 'string' || Array.isArray(fallback) || fallback === false ? (fallback as FallbackLocale) : undefined,
  }
}

/** The layout before and after the prop hooks of one save. */
export type HookChanges = { input: Layout; output: Layout }

/** The prop hook changes a save of `collection`/`id` recorded in its `context`, or null. */
export function hookChangesOf(context: Record<string, unknown> | undefined, collection: string, id: unknown): HookChanges | null {
  const value = docEntry(context, HOOK_CHANGES_CONTEXT, collection, id)
  return isPlainObject(value) && isPlainObject(value.input) && isPlainObject(value.output) ? (value as HookChanges) : null
}

/**
 * A save by the plugin itself: the session's draft, publish / unpublish / revert, or the template
 * "Default" flag. It keeps Payload's document lock and skips the stale-save check.
 */
/** The start of the error when content mode refuses a Restore that would change the design. */
export const RESTORE_DESIGN_MESSAGE = 'This version has a different design, so only a designer can restore it.'

/** Payload's Restore of a version (its operation sets this flag): the version's values are the truth. */
function isRestore(context: Record<string, unknown> | undefined): boolean {
  return Boolean(context?.isRestoringVersion)
}

function isPluginSave(context: Record<string, unknown> | undefined): boolean {
  return Boolean(context?.[SESSION_SAVE_CONTEXT] || context?.[KEEP_LAYOUT_CONTEXT] || context?.[KEEP_LOCK_CONTEXT])
}

/**
 * Before a plugin save, remembers Payload's lock on the document, so `layoutAfterChange` can put
 * it back (Payload deletes the lock on every update). Also before a save by someone who has the
 * builder's settings drawer open: their own lock stays while the drawer is open, so others keep
 * getting the "Document locked" dialog between autosaves. See live/fieldsGuard.ts.
 */
export function keepLockBeforeOperation(options: { collection: string; settingsLocks?: SettingsLocks }): CollectionBeforeOperationHook {
  const holders = options.settingsLocks ?? defaultSettingsLocks()
  return async ({ args, context, operation, req }) => {
    const id = (args as { id?: unknown }).id
    if (operation !== 'update' || !context) return args
    if (typeof id !== 'string' && typeof id !== 'number') return args
    const payload = req.payload as unknown as LockPayload
    if (isPluginSave(context)) {
      await rememberLocks({ payload, req, collection: options.collection, id, context })
      return args
    }
    const userId = (req.user as { id?: unknown } | null | undefined)?.id
    if ((typeof userId === 'string' || typeof userId === 'number') && holders.has(options.collection, id, userId)) {
      // A save from the open drawer: it is still open.
      holders.renew(options.collection, id, userId)
      await rememberLocks({ payload, req, collection: options.collection, id, context, owner: userId })
    }
    return args
  }
}

export function isGeneratedCss(value: unknown): value is GeneratedCss {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return typeof v.hash === 'string' && typeof v.css === 'string'
}

/**
 * What the CSS of every layout in one save or one maintenance run shares: the CSS options with the
 * theme's variables, the text of the CSS entry and the local files it imports
 * (`@import "./tones.css"`), and the names of the editable classes (their own stylesheet covers
 * them, so the layout's CSS leaves them out).
 */
export type LayoutCssContext = { options: CssOptions; entryText: string; editable: ReadonlySet<string> }

export async function layoutCssContext(payload: Payload, css: CssOptions): Promise<LayoutCssContext> {
  const [options, editable, entryText] = await Promise.all([
    withThemeVariables(payload, css),
    classNamesFor(payload).catch(() => [] as string[]),
    // The compile reports a missing entry file. The hash stays usable.
    cssSourceText(css.entry).catch(() => ''),
  ])
  return { options, entryText, editable: new Set(editable) }
}

/**
 * The classes a layout's generated CSS covers, and the hash the stored CSS carries. The hash covers
 * the class list, the entry CSS and the theme's variable names (`bg-brand` compiles only while
 * `brand` exists), so a change to any of them compiles again.
 */
export function layoutCssKey(context: LayoutCssContext, layout: Layout, blocks: readonly BlockDefinition[]): { classes: string[]; hash: string } {
  // Block definitions add the classes their components use, so those reach the CSS too.
  const classes = withoutClassNames(collectClasses(layout, blocks as BlockDefinition[]), context.editable)
  const hash = createHash('sha256')
  hash.update(classes.join(' '))
  hash.update('\0')
  hash.update(context.entryText)
  if (context.options.themeCss) hash.update(context.options.themeCss)
  return { classes, hash: hash.digest('hex').slice(0, 16) }
}

/** The generated CSS for a key of `layoutCssKey`. Throws when Tailwind fails. */
export async function compileLayoutCss(context: LayoutCssContext, key: { classes: string[]; hash: string }): Promise<GeneratedCss> {
  if (key.classes.length === 0) return { hash: key.hash, css: '' }
  return { hash: key.hash, css: await compileClasses(key.classes, context.options) }
}

function formatErrors(errors: LayoutError[]): string {
  return errors
    .map((error) => (error.path ? `${error.path}: ${error.message}` : error.message))
    .join('\n')
}

/** What the props' own `validate` functions need. Without it, they do not run. */
export type FieldCheck = {
  registry: FieldRegistry
  /** `data` is the whole document; `req` is required. */
  ctx: FieldRunContext
  previous?: Layout | null
}

/**
 * Every problem of a layout, split for this save. With `publishing`, missing required props,
 * values outside their limits, the props' own `validate` messages, nesting and binding problems
 * block too. The save hook and the publish endpoint share this, so the endpoint can name the
 * blocks before it calls Payload. Bound props may stay empty. The `validate` functions run only
 * when publishing: their messages never block a draft, so drafts skip the cost.
 */
export async function checkLayout(
  layout: Layout,
  options: {
    blocks: readonly BlockDefinition[]
    publishing: boolean
    bindings?: BindingCheck
    doc?: Record<string, unknown>
    fields?: FieldCheck
    /** The document's locales: translations are checked too, and their problems name the locale. */
    localization?: LocaleSettings | null
  },
): Promise<{ blocking: LayoutError[]; warnings: LayoutError[] }> {
  const { blocks, publishing, bindings, fields, localization } = options
  const errors = withoutBoundRequired(validateLayout(layout, blocks as BlockDefinition[], { localization }), layout)
  if (bindings) errors.push(...validateBindings(layout, blocks, bindings.sources, bindings.collectionOf(options.doc ?? {})))
  if (publishing && fields) {
    errors.push(...(await runPropValidators(layout, { blocks, registry: fields.registry, previous: fields.previous, ctx: fields.ctx, localization: localization ?? null })))
  }
  const blocking: LayoutError[] = []
  const warnings: LayoutError[] = []
  for (const error of errors) {
    if (isBlockingError(error, publishing)) blocking.push(error)
    else warnings.push(error)
  }
  return { blocking, warnings }
}

/**
 * Session guard: while editors have the document open, the live session owns the layout. A save
 * from anywhere else (a stale autosave, Publish, the REST API) gets the session's layout, so it can
 * never overwrite collaborators. Publish therefore publishes the session. True when it did.
 */
function takeSessionLayout(
  { collection: slug, field, sessions }: Pick<HookOptions, 'collection' | 'field' | 'sessions'>,
  save: { context: Record<string, unknown>; data: Record<string, unknown>; docId: string | number | undefined; operation: string; own: boolean },
): boolean {
  const { context, data, docId } = save
  if (docId === undefined) return false
  // Payload's Restore writes the version: its layout is the truth (the session takes it after the commit).
  const open = save.operation === 'update' && !save.own && !isRestore(context) ? sessions?.peek(slug, docId) : null
  // A Restore or Revert runs: its layout may still be rolled back. Refused at once, never
  // waiting while this save holds the write gate (the action's save needs it).
  if (open?.resetting) throw new APIError('Not saved: this document is being restored or reverted. Try again in a moment.', 409, undefined, true)
  // The hook changes of a committed save are not in the session's layout yet: copying it now
  // would store the layout without them. Refused at once for the same reason.
  if (open?.adopting) throw new APIError('Not saved: the live editor is still taking in the last save. Try again in a moment.', 409, undefined, true)
  if (open) data[field] = structuredClone(open.layout)
  // Cleared when not guarded: an earlier guarded save of this document in the same request does not count.
  setDocEntry(context, GUARD_SEQ_CONTEXT, slug, docId, open?.seq)
  setDocEntry(context, GUARD_SESSION_CONTEXT, slug, docId, open?.sessionId)
  return Boolean(open)
}

/** Compiles the layout's classes into the generated CSS field, unless the stored CSS still fits. */
async function storeLayoutCss({ collection: slug, field, cssField, blocks, css }: HookOptions, payload: Payload, data: Record<string, unknown>, layout: Layout, previous: unknown): Promise<void> {
  const cssContext = await layoutCssContext(payload, css)
  const key = layoutCssKey(cssContext, layout, blocks)
  if (isGeneratedCss(previous) && previous.hash === key.hash) {
    data[cssField] = previous
    return
  }
  try {
    data[cssField] = await compileLayoutCss(cssContext, key)
  } catch (error) {
    payload.logger.error({ err: error, msg: `[websiteBuilder] CSS compile failed for ${slug}.${field}. Kept the previous CSS.` })
    if (isGeneratedCss(previous)) data[cssField] = previous
  }
}

/**
 * Notes what the props' hooks and the form sync changed, for the after-change hook: it sends the
 * changes to open editors.
 */
function noteHookChanges(req: PayloadRequest, context: Record<string, unknown>, slug: string, docId: string | number, before: Layout, after: Layout) {
  const changes = sameJson(before, after) ? undefined : ({ input: before, output: structuredClone(after) } satisfies HookChanges)
  setDocEntry(context, HOOK_CHANGES_CONTEXT, slug, docId, changes)
  // A Local API call with this `req` in the form sync (the forms it reads and writes) gave the
  // request a new context object (Payload spreads `req.context` into a copy). The after-change
  // hook reads that one, so the changes go there too, else open editors never get them.
  const current = (req as { context?: Record<string, unknown> }).context
  if (current && current !== context) setDocEntry(current, HOOK_CHANGES_CONTEXT, slug, docId, changes)
}

/**
 * Normalizes and validates the layout, then compiles its classes into the generated CSS field.
 * The layout is only normalized, never rewritten: autosave does not send server changes back
 * to the editor. Compile errors are logged and keep the previous CSS, so saving never fails
 * because of CSS.
 *
 * Validation: unknown props and unknown block keys are logged, never blocking. Missing required
 * props, blocks in slots that refuse them and bindings the prop cannot use block only when the
 * document is published (collections with drafts). On collections without drafts they are
 * logged. All other errors (shape, duplicate ids, unknown block types, wrong prop types) always
 * block. The error text is readable ("Image: choose an image"); raw paths go to the server log.
 */
export function layoutBeforeChange(options: HookOptions): CollectionBeforeChangeHook {
  const { collection: slug, field, cssField, blocks, sessions, bindings, fieldRegistry: registry } = options
  const localization = options.localization ?? null
  const clock = options.fieldClock ?? defaultFieldClock()
  // The layout and the plugin's own fields: the session protects them, not the stale-save check.
  const pluginFields = new Set([field, cssField, richTextFieldName(field), ...(options.ownFields ?? [])])

  return async ({ collection, context, data, operation, originalDoc, req }) => {
    if (!data) return data

    const docId = originalDoc?.id as string | number | undefined
    const own = Boolean(context?.[SESSION_SAVE_CONTEXT] || context?.[KEEP_LAYOUT_CONTEXT])
    const guarded = takeSessionLayout(options, { context, data, docId, operation, own })

    // Stale-save check for the other fields (title, slug, SEO, …): a form loaded before someone
    // else changed a field must not undo that change. See live/fieldsGuard.ts.
    if (operation === 'update' && docId !== undefined) {
      const conflicts = checkStaleSave({
        clock,
        collection: slug,
        id: docId,
        data,
        originalDoc,
        skip: pluginFields,
        user: req.user,
        context,
        // A restore writes a version's values with that version's `updatedAt`: not a stale form.
        pluginSave: isPluginSave(context) || isRestore(context),
      })
      if (conflicts.length > 0) {
        throw new APIError(staleSaveMessage(conflicts, (name) => topFieldLabel(collection.fields, name)), 409, staleSaveErrors(conflicts), true)
      }
    }

    const previous: unknown = originalDoc?.[cssField]
    // The generated field is server-owned. Ignore what the client sends.
    delete data[cssField]

    // A KEEP_LAYOUT save re-stores an already published layout (only another field changes), so
    // rules added since then do not block it.
    const publishing =
      Boolean(collection.versions?.drafts) && (data._status ?? originalDoc?._status) === 'published' && !context?.[KEEP_LAYOUT_CONTEXT]
    const merged = { ...originalDoc, ...data }
    const ctx: FieldRunContext = {
      layoutField: field,
      req,
      collection,
      context,
      operation,
      id: docId,
      data,
      originalDoc,
      overrideAccess: context?.[OVERRIDE_ACCESS_CONTEXT] !== false,
    }
    const fieldCheck = (saved: Layout | null): FieldCheck | undefined =>
      registry ? { registry, previous: saved, ctx: { ...ctx, data: merged } } : undefined
    const reject = (layout: Layout, blocking: LayoutError[]): never => {
      req.payload.logger.info(`[websiteBuilder] ${slug}.${field} not saved:\n${formatErrors(blocking)}`)
      // One entry for the field, so the admin shows every problem under it.
      const lines = describeLayoutErrors(layout, blocking, blocks, { localization }).map((issue) => issue.message)
      throw new ValidationError({ collection: slug, errors: [{ path: field, message: lines.join('\n') }], req }, req.t)
    }

    // The layout in the database. With localization, `originalDoc` holds one locale's view, so it is read again.
    const stored = async (): Promise<Layout | null> =>
      (localization && docId !== undefined ? await storedLayout(req, collection, docId, field) : null) ??
      (isPlainObject(originalDoc?.[field]) ? normalizeLayout(originalDoc[field]) : null)

    // Forms on pages go to the forms collection when the page is published (or saved, without drafts).
    const syncForms = options.formSync && docId !== undefined && (publishing || !collection.versions?.drafts) ? options.formSync : null
    if (data[field] === undefined) {
      // Partial update without the layout: the stored layout and CSS stay. A publish of that kind
      // (REST `{ _status: 'published' }`) still writes the page's forms, on the stored layout, or
      // at least runs the props' own `validate` functions.
      const saved = publishing && (syncForms || registry) ? await stored() : null
      if (!saved) return data
      if (!syncForms) {
        const { blocking } = await checkLayout(saved, { blocks, publishing, bindings, doc: merged, fields: fieldCheck(saved), localization })
        if (blocking.length > 0) reject(saved, blocking)
        return data
      }
      data[field] = saved
    }

    const savedLayout = await stored()
    let layout: Layout = normalizeLayout(data[field])
    // A layout read in one locale and sent back (REST, the Local API, the Edit view): its
    // localized props go to that locale, and the other locales keep their values, as Payload saves
    // localized fields. The session's own saves, guarded saves and Revert / Restore send the stored form.
    if (localization && !own && !guarded && !context?.[STORED_LAYOUT_CONTEXT] && !hasLocaleValues(layout)) {
      const at = requestLocale(req, localization)
      if (at) layout = mergeLocaleView(savedLayout, layout, at.locale, blocks, localization)
    }
    // Content mode (editor.canEditDesign): a user's own save (REST, GraphQL, the Edit view) and
    // Payload's Restore of a version may change only content. The live session checks each edit
    // when it arrives, so its saves, the guarded saves and the plugin's own saves are not checked
    // again. A restore is compared with the session's layout when one is open (it holds edits
    // that are not saved yet), else with the stored layout.
    const restoring = isRestore(context)
    const userSave = !own && !guarded && !isPluginSave(context) && context?.[OVERRIDE_ACCESS_CONTEXT] === false
    if (userSave && req.user && !(await canEditDesign(req))) {
      const current = (restoring && docId !== undefined ? sessions?.peek(slug, docId)?.layout : undefined) ?? savedLayout ?? EMPTY_LAYOUT
      const problem = contentModeProblem(current, layout, blocks)
      if (problem) throw new APIError(restoring ? `${RESTORE_DESIGN_MESSAGE} ${problem}` : problem, 403, undefined, true)
    }
    // The layout before the props' hooks and the form sync: their changes go to open editors.
    const propHooks = Boolean(registry && (hasPropHooks(registry, 'beforeValidate') || hasPropHooks(registry, 'beforeChange')))
    const beforeHooks = propHooks || syncForms ? structuredClone(layout) : null
    if (registry) {
      // Field access. The live session checks every edit when it arrives (session.ts), so its
      // saves and the layouts the guard put in are not checked again. Other saves (REST, the
      // Local API as a user, the Edit view) lose the changes the user may not make.
      if (!own && !guarded && context?.[OVERRIDE_ACCESS_CONTEXT] === false) {
        const withoutLayout = { ...originalDoc, [field]: undefined }
        const reverted = await enforcePropAccess(layout, { before: savedLayout, doc: withoutLayout, blocks, registry, ctx, localization })
        if (reverted.length > 0) {
          req.payload.logger.info(
            `[websiteBuilder] ${slug}.${field}: kept the saved value of props the user may not change: ${reverted.map((d) => d.path).join(', ')}`,
          )
        }
      }
      // Prop hooks, in Payload's order: beforeValidate, then beforeChange, then validation.
      if (propHooks) {
        await runPropHooks('beforeValidate', layout, { blocks, registry, previous: savedLayout, ctx, localization })
        await runPropHooks('beforeChange', layout, { blocks, registry, previous: savedLayout, ctx, localization })
      }
    }
    const { blocking, warnings } = await checkLayout(layout, { blocks, publishing, bindings, doc: merged, fields: fieldCheck(savedLayout), localization })
    if (blocking.length > 0) reject(layout, blocking)
    // Only a layout that passed its checks writes forms (same transaction: a failed save writes none).
    if (syncForms && docId !== undefined) layout = await syncForms(layout, { req, id: docId, data, originalDoc })
    if (beforeHooks && docId !== undefined) noteHookChanges(req, context, slug, docId, beforeHooks, layout)
    const logged = warnings.filter(isLayoutWarning)
    if (logged.length > 0) {
      req.payload.logger.warn(`[websiteBuilder] ${slug}.${field} saved with warnings:\n${formatErrors(logged)}`)
    }
    data[field] = layout

    await storeLayoutCss(options, req.payload, data, layout, previous)
    return data
  }
}

/**
 * After a guarded save stored the session's layout, the session does not need to save that
 * state again. This matters after Publish: a later draft save of the same layout would mark the
 * document as changed.
 */
export function layoutAfterChange(options: {
  collection: string
  sessions: SessionManager
  /** Events and records wait for the commit of the save. Default: the process-wide gate. */
  writeGate?: WriteGate
  fieldClock?: FieldClock
  /** For the props' `afterChange` hooks: the layout field, the blocks, the field registry and the locales. */
  props?: { field: string; blocks: readonly BlockDefinition[]; registry: FieldRegistry; localization?: LocaleSettings | null }
}): CollectionAfterChangeHook {
  const clock = options.fieldClock ?? defaultFieldClock()
  const gate = options.writeGate ?? defaultWriteGate()
  const props = options.props
  return async ({ collection, context, data, doc, operation, previousDoc, req }) => {
    if (doc?.id === undefined) return doc
    // This document's own entry: a save another document's hook ran with the same `req` never counts.
    const seq = guardSeqOf(context, options.collection, doc.id)
    // Only after the save committed (never after a rollback): editors that hear of it reload the
    // values, and must find them stored.
    const afterCommit = (fn: () => void) => gate.afterCommit(req, writeKey(options.collection, doc.id as string | number), fn)
    if (seq !== undefined) {
      // Editors show the page frame again when this save changed a region's field.
      const fields = operation === 'update' ? changedFieldsOf(context, options.collection, doc.id) : []
      const guarded = docEntry(context, GUARD_SESSION_CONTEXT, options.collection, doc.id)
      const source = typeof guarded === 'string' ? { sessionId: guarded } : {}
      const info = { updatedAt: doc.updatedAt, status: doc._status, fields, ...source }
      // The save ran the prop hooks on the session's layout. Every editor gets the changed values.
      const changes = hookChangesOf(context, options.collection, doc.id)
      const docId = doc.id as string | number
      afterCommit(() => {
        options.sessions.markSaved(options.collection, docId, seq, info)
        if (changes) options.sessions.adoptSaved(options.collection, docId, { ...changes, seq, ...source })
      })
    } else if (operation === 'update' && context?.[KEEP_LAYOUT_CONTEXT] && !context?.[SESSION_SAVE_CONTEXT]) {
      // A plugin save that left the layout alone (another template's "Default" flag): editors hear
      // of it, and an open session reads the other fields again (field access reads them).
      const docId = doc.id as string | number
      const info = { updatedAt: doc.updatedAt, status: doc._status, fields: changedFieldsOf(context, options.collection, docId) }
      afterCommit(() => options.sessions.externalSaved(options.collection, docId, info))
    }
    // The props' afterChange hooks. As in Payload, what they return changes only the returned document.
    let result = doc
    if (props && hasPropHooks(props.registry, 'afterChange') && isPlainObject(doc[props.field])) {
      const layout = structuredClone(doc[props.field]) as Layout
      const previous = isPlainObject(previousDoc?.[props.field]) ? normalizeLayout(previousDoc[props.field]) : null
      const changed = await runPropHooks('afterChange', layout, {
        blocks: props.blocks,
        registry: props.registry,
        previous,
        ctx: { layoutField: props.field, req, collection, context, operation, id: doc.id, data, originalDoc: doc, previousDoc },
        localization: props.localization ?? null,
      })
      if (changed) result = { ...doc, [props.field]: layout }
    }
    if (operation !== 'update') return result
    // The work keeps no reference to `req`: the gate ends a hold when its request is collected.
    const recorded = { ...doc }
    const user = req.user
    // A restore of a version, after its commit. Payload's Restore: editors take the restored layout.
    // The builder's Restore (STORED_LAYOUT) reset the session to that layout itself, so it stays:
    // the session only reads the other fields again (they are the version's now).
    if (isRestore(context)) {
      const docId = doc.id as string | number
      const layoutChanged = !context?.[STORED_LAYOUT_CONTEXT]
      const info = { updatedAt: doc.updatedAt, status: doc._status, fields: changedFieldsOf(context, options.collection, docId), layoutChanged }
      afterCommit(() => options.sessions.externalSaved(options.collection, docId, info))
    }
    afterCommit(() => recordFieldChanges({ clock, collection: options.collection, doc: recorded, user, context }))
    // Same transaction as Payload's delete of the lock, so nobody sees the document unlocked.
    await restoreLocks({ payload: req.payload as unknown as LockPayload, req, collection: options.collection, id: doc.id, context })
    return result
  }
}

/**
 * The layout field's `beforeValidate` hook: records the operation's `overrideAccess` in `context`,
 * because the collection's `beforeChange` hooks do not get it (field access needs it).
 */
export function recordOverrideAccess(): FieldHook {
  return ({ context, overrideAccess, value }) => {
    if (context) context[OVERRIDE_ACCESS_CONTEXT] = overrideAccess === true
    return value
  }
}

/**
 * The layout field's `afterRead` hook: runs the props' `afterRead` hooks and leaves out the props
 * the user may not read (`access.read`, unless `overrideAccess`). It runs for every read: REST,
 * GraphQL, the Local API, versions, and the live session when it loads the document. The plugin's
 * own reads for Revert and Restore set `RAW_LAYOUT_CONTEXT` and get the stored layout.
 */
export function layoutAfterRead(options: {
  field: string
  blocks: readonly BlockDefinition[]
  registry: FieldRegistry
  /** The locales of localized props. A read in one locale gets that locale's view. */
  localization?: LocaleSettings | null
}): FieldHook {
  const { field, blocks, registry } = options
  const localization = options.localization ?? null
  return async (args) => {
    const { value, context, overrideAccess } = args
    if (!isPlainObject(value) || context?.[RAW_LAYOUT_CONTEXT]) return value
    // Localization: a read in one locale (REST `?locale=de`, the Local API's `locale`) gets that
    // locale's values with Payload's fallback, and no `locales`. `locale=all` and the live
    // session's load get the stored form.
    const at = localization && !context?.[ALL_LOCALES_CONTEXT] ? requestLocale(args.req, localization) : null
    const view = at && localization ? resolveLayoutLocale(normalizeLayout(value), blocks, localization, at.locale, at.fallback) : null
    const hooks = hasPropHooks(registry, 'afterRead')
    const read = !overrideAccess && hasPropAccess(registry, 'read')
    if (!hooks && !read) return view ?? value
    const doc = (args.data ?? {}) as Record<string, unknown>
    const layout = structuredClone(view ?? value) as Layout
    // The stored form: the hooks and read access apply to every locale's values too.
    const perLocale = view ? undefined : localization
    const ctx: FieldRunContext = {
      layoutField: field,
      req: args.req,
      collection: args.collection,
      context,
      operation: 'read',
      id: doc.id as string | number | undefined,
      data: doc,
      originalDoc: doc,
      overrideAccess,
      findMany: args.findMany,
      depth: args.depth,
      currentDepth: args.currentDepth,
      draft: args.draft,
      showHiddenFields: args.showHiddenFields,
    }
    if (hooks) await runPropHooks('afterRead', layout, { blocks, registry, ctx, localization: perLocale })
    if (read) await filterUnreadableProps(layout, { blocks, registry, ctx, doc, localization: perLocale })
    return layout
  }
}

// ---------------------------------------------------------------------------
// Collections whose layout field is their own Payload `blocks` field
// ---------------------------------------------------------------------------
//
// The field is the one source of truth, and Payload owns it: its own validation, hooks and access
// run on every save, exactly once, and no save gets another layout put in. The builder's live
// session reads the field and writes it with its codec (live/storage.ts). These hooks only keep
// saves from overwriting each other and tell open editors about saves from elsewhere.

/**
 * The stale-save check for a Payload blocks collection: a form loaded before someone else changed
 * a field (the page's blocks included) must not undo that change. See live/fieldsGuard.ts.
 */
export function payloadBlocksBeforeChange(options: {
  collection: string
  field: string
  skip: readonly string[]
  fieldClock?: FieldClock
  fieldHistory?: FieldHistory
}): CollectionBeforeChangeHook {
  const clock = options.fieldClock ?? defaultFieldClock()
  const history = options.fieldHistory ?? defaultFieldHistory()
  const skip = new Set(options.skip)
  return ({ collection, context, data, operation, originalDoc, req }) => {
    if (!data) return data
    const docId = originalDoc?.id as string | number | undefined
    if (operation !== 'update' || docId === undefined) return data
    // A form loaded before the blocks last changed (the settings drawer while the canvas saves):
    // blocks it left as loaded keep the newer blocks, changed ones are a conflict.
    history.remember(options.collection, docId, options.field, originalDoc?.updatedAt, originalDoc?.[options.field])
    const blocks = isPluginSave(context) || isRestore(context)
      ? []
      : keepNewerField({ history, clock, collection: options.collection, id: docId, field: options.field, data, originalDoc })
    if (blocks.length > 0) {
      throw new APIError(staleSaveMessage(blocks, (name) => topFieldLabel(collection.fields, name)), 409, staleSaveErrors(blocks), true)
    }
    const conflicts = checkStaleSave({ clock, collection: options.collection, id: docId, data, originalDoc, skip, user: req.user, context, pluginSave: isPluginSave(context) || isRestore(context) })
    if (conflicts.length > 0) {
      throw new APIError(staleSaveMessage(conflicts, (name) => topFieldLabel(collection.fields, name)), 409, staleSaveErrors(conflicts), true)
    }
    return data
  }
}

/**
 * After a save of a Payload blocks collection committed: open editors hear of it, and when it
 * came from outside the live session (the Edit view, REST, the Local API) and changed the blocks,
 * the session takes the stored blocks before its next save. Records the changed fields for the
 * stale-save check, and keeps Payload's document lock across the plugin's own saves.
 */
export function payloadBlocksAfterChange(options: {
  collection: string
  field: string
  sessions: SessionManager
  writeGate?: WriteGate
  fieldClock?: FieldClock
}): CollectionAfterChangeHook {
  const clock = options.fieldClock ?? defaultFieldClock()
  const gate = options.writeGate ?? defaultWriteGate()
  return async ({ context, doc, operation, req }) => {
    if (doc?.id === undefined || operation !== 'update') return doc
    const docId = doc.id as string | number
    const fields = changedFieldsOf(context, options.collection, docId)
    // The session's own save tells editors itself; Revert and Restore reset the session themselves.
    const own = Boolean(context?.[SESSION_SAVE_CONTEXT])
    const resets = Boolean(context?.[STORED_LAYOUT_CONTEXT])
    const info = { updatedAt: doc.updatedAt, status: doc._status, fields, layoutChanged: !own && !resets && (fields.includes(options.field) || isRestore(context)) }
    // The work keeps no reference to `req`: the gate ends a hold when its request is collected.
    const recorded = { ...doc }
    const user = req.user
    gate.afterCommit(req, writeKey(options.collection, docId), () => {
      if (!own) options.sessions.externalSaved(options.collection, docId, info)
      recordFieldChanges({ clock, collection: options.collection, doc: recorded, user, context })
    })
    // Same transaction as Payload's delete of the lock, so nobody sees the document unlocked.
    await restoreLocks({ payload: req.payload as unknown as LockPayload, req, collection: options.collection, id: docId, context })
    return doc
  }
}
