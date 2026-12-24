// Reads, changes and checks the layout of one document.

import { z } from 'zod'

import { withoutBoundRequired } from '../core/bindings'
import { runPropValidators } from '../core/fieldValidate'
import { createId } from '../core/ids'
import { resolveLayoutLocale, stampLocale, untranslatedKeys } from '../core/locale'
import { normalizeLayout, walkBlocks } from '../core/tree'
import type { Layout, Operation } from '../core/types'
import { validateLayout } from '../core/validate'
import { splitLayoutErrors } from '../live/apply'
import { builderConfigOf } from '../live/document'
import { fieldRegistryOf } from '../live/fieldChecks'
import { codecOf } from '../live/storage'
import { builderViewPath, documentPath, draftPreviewPath } from '../plugin/links'
import { collectionConfig, errorMessage, fail, loadDraft, localeArgOf, localizationOf, localizedPropsOf, type McpContext, text } from './context'
import { operationSchema } from './schemas'
import { changeSummary, contextOnlyWarnings, repairRootParents, touchedIds } from './shared'
import type { BuilderMcpTool } from './types'

const NO_DIRECT_EDIT =
  'Builder layouts change only through applyOperations and insertSection. Never write the layout field with updateDocument or patchLayout: they skip these checks and do not reach open editors.'

/** getLayout, applyOperations, validateLayout and getPreviewUrl. */
export function layoutTools(context: McpContext): BuilderMcpTool[] {
  const { options, blocksOf, fieldOf, collectionArg, rendersWithoutDocument, idArg, localeArg, apply, touchedWarnings, currentLayout, siteOf } = context

  const getLayout: BuilderMcpTool = {
    name: 'getLayout',
    routing: { kind: 'collection', action: 'read' },
    description: [
      'Returns the current DRAFT layout of a document with every block id, including unsaved live edits by people who have the page open, plus `version` (the saved draft\'s updatedAt). Call it before applyOperations to get the ids you target. A person may edit the page at the same time, so read it again before a large change.',
      'Localized sites (the result has `localization`): every locale shares one structure (blocks, order, classes); only localized props (`localizedProps`) differ per locale. Pass `locale` to read that locale\'s values: props it has not translated show the fallback value and are listed in `untranslated` (block id -> props). To translate, call applyOperations with the same `locale` and "update" ops for those props.',
    ].join('\n\n'),
    parameters: { collection: collectionArg, id: idArg, locale: localeArg },
    handler: async (args, req) => {
      const blocks = blocksOf(req)
      const collection = String(args.collection)
      const at = localeArgOf(req, collection, args.locale)
      if (typeof at === 'string') return fail(at)
      let doc: Record<string, unknown>
      try {
        doc = await loadDraft(req, collection, String(args.id))
      } catch (error) {
        return fail(errorMessage(error))
      }
      const titleField = collectionConfig(req, collection)?.admin?.useAsTitle
      let current: Awaited<ReturnType<typeof currentLayout>>
      try {
        current = await currentLayout(req, collection, doc)
      } catch (error) {
        return fail(errorMessage(error))
      }
      const { settings } = at
      let localized: Record<string, unknown> = {}
      if (settings) {
        const locale = at.locale ?? settings.defaultLocale
        const untranslated: Record<string, string[]> = {}
        if (locale !== 'all') {
          walkBlocks(current.layout, (block) => {
            const keys = untranslatedKeys(block, blocks, settings, locale)
            if (keys.length > 0) untranslated[block.id] = keys
          })
        }
        localized = {
          locale,
          localization: { defaultLocale: settings.defaultLocale, locales: settings.locales, fallback: settings.fallback },
          localizedProps: localizedPropsOf(current.layout, blocks),
          ...(Object.keys(untranslated).length > 0 ? { untranslated } : {}),
          ...(locale === 'all' ? {} : { layout: resolveLayoutLocale(current.layout, blocks, settings, locale) }),
        }
      }
      return text({
        collection,
        id: doc.id,
        ...(titleField && typeof doc[titleField] === 'string' ? { title: doc[titleField] } : {}),
        ...(doc._status ? { status: doc._status } : {}),
        version: doc.updatedAt,
        ...current,
        ...localized,
      })
    },
  }

  const applyOperationsTool: BuilderMcpTool = {
    name: 'applyOperations',
    routing: { kind: 'collection', action: 'update' },
    description: [
      'Edits the draft layout of a document (a page, or a template: collection = the templates collection, id from listTemplates) with operations, applied in order, all or nothing. Saves a draft about a second later (never publishes). People with the page open see each change live.',
      'Operations: insert { block, to }, move { id, to }, remove { id }, duplicate { id, newId? }, update { id, props?, unsetProps?, className?, addClassName?, removeClassName?, hidden?, label?, bindings?, visibility?, motion?, attrs?, partClassName? }. update merges props and bindings (null removes a binding); className REPLACES all classes, while addClassName and removeClassName (space-separated) change single classes and keep the rest; visibility replaces all conditions; motion merges per kind, attrs per key, partClassName per part; null removes.',
      'Position { parentId (null = page root), slot? (default "children"), index }: index is the FINAL index in the target list (for a move in the same list, count after the block leaves). New ids: "b_" plus 6 lowercase letters or digits. Get current ids with getLayout. The block format, motion presets and visibility are in the listBlocks `guide`.',
      'Errors name the failing operation, and nothing is saved: wrong prop types, a block type a slot (or a slot further up) does not accept, a full slot (maxBlocks). The result lists `changes` (id, type, changed keys, the new className) and `warnings` for the blocks it touched: allowed in drafts but they block publishing (for example an empty required prop); "no-effect" warnings mark keys that do nothing there.',
      'Localized sites: with `locale`, update props write that locale\'s values of localized props; everything else changes every locale. Blocks inserted with `locale` hold their localized props in that locale only (the default locale stays empty until written). Without `locale`: the default locale.',
      NO_DIRECT_EDIT,
    ].join('\n\n'),
    parameters: {
      collection: collectionArg,
      id: idArg,
      operations: z.array(operationSchema).min(1).describe('Operations, applied in order.'),
      locale: localeArg,
    },
    handler: async (args, req) => {
      const collection = String(args.collection)
      const at = localeArgOf(req, collection, args.locale)
      if (typeof at === 'string') return fail(at)
      if (at.locale === 'all') return fail('`locale` "all" only reads. Write one locale at a time.')
      const ops = (args.operations as Record<string, unknown>[]).map((op) =>
        op.type === 'duplicate' && !op.newId ? { ...op, newId: createId() } : op,
      )
      // New blocks are written in the locale too: an AI that works in German writes German.
      // A root parentId models send as text ("__PAGE_ROOT__", "root") becomes null, as in insertSection.
      let before: Layout = { version: 1, blocks: [] }
      const result = await apply(req, collection, String(args.id), (layout) => {
        before = layout
        return stampLocale(repairRootParents(layout, ops as Operation[]).ops, at.locale, at.settings, { inserts: true })
      })
      if (!result.ok) return fail(result.error, result.errors)
      return text({
        ok: true,
        seq: result.seq,
        applied: result.ops.length,
        changedIds: [...touchedIds(result.ops)],
        changes: changeSummary(before, result.layout, result.ops),
        ...touchedWarnings(req, collection, result),
      })
    },
  }

  const validateLayoutTool: BuilderMcpTool = {
    name: 'validateLayout',
    routing: { kind: 'collection', action: 'read' },
    description:
      'Checks a layout against the block schemas without saving. Pass `layout` (the JSON object) to check a layout you wrote, or only `id` to check the document\'s current draft. Returns `errors` (block a save) and `warnings` (allowed in drafts, but they block publishing: missing required props, values outside their limits, slots with fewer blocks than their minBlocks, messages from the validate functions of props; unknown props and "no-effect" keys, such as visibility on a normal page, never block).',
    parameters: {
      collection: collectionArg,
      id: idArg.optional(),
      layout: z.unknown().optional().describe('A layout { version: 1, blocks: [...] }. Leave out to check the saved draft.'),
    },
    handler: async (args, req) => {
      const blocks = blocksOf(req)
      let layout: unknown = args.layout
      if (typeof layout === 'string') {
        try {
          layout = JSON.parse(layout)
        } catch {
          return fail('`layout` is not valid JSON')
        }
      }
      let doc: Record<string, unknown> | null = null
      if (layout === undefined) {
        if (!args.id) return fail('Pass `layout` or `id`.')
        try {
          doc = await loadDraft(req, String(args.collection), String(args.id))
          layout = (await currentLayout(req, String(args.collection), doc)).layout
        } catch (error) {
          return fail(errorMessage(error))
        }
      }
      const localization = localizationOf(req, String(args.collection))
      const { blocking, warnings } = splitLayoutErrors(withoutBoundRequired(validateLayout(layout, blocks, { localization }), layout))
      // A Payload blocks field refuses what it cannot store (classes, animations, other block types).
      const codec = codecOf(builderConfigOf(req.payload)?.collections[String(args.collection)])
      if (blocking.length === 0) {
        for (const message of codec.problems(normalizeLayout(layout))) blocking.push({ path: '', message, code: 'invalid' })
      }
      // The props' own `validate` functions (publish only, so they are warnings), on a layout that
      // has the right shape.
      if (blocking.length === 0) {
        const collection = String(args.collection)
        const field = fieldOf(collection)
        const normalized = normalizeLayout(layout)
        warnings.push(
          ...(await runPropValidators(normalized, {
            blocks,
            registry: fieldRegistryOf(req.payload),
            ctx: {
              layoutField: field,
              req,
              collection: collectionConfig(req, collection) ?? null,
              operation: 'update',
              id: args.id === undefined ? undefined : String(args.id),
              data: { ...doc, [field]: normalized },
              overrideAccess: false,
            },
            localization,
          })),
        )
      }
      if (blocking.length === 0 && rendersWithoutDocument(req, String(args.collection))) warnings.push(...contextOnlyWarnings(normalizeLayout(layout)))
      return text({ valid: blocking.length === 0, errors: blocking, warnings })
    },
  }

  const getPreviewUrl: BuilderMcpTool = {
    name: 'getPreviewUrl',
    routing: { kind: 'collection', action: 'read' },
    description:
      'Returns the links of a document: `url` (the public page), `previewUrl` (the draft preview, when the site has one) and `editorUrl` (the full-screen builder in the admin, where a person can watch your changes live). Give these links to the user.',
    parameters: { collection: collectionArg, id: idArg },
    handler: async (args, req) => {
      const collection = String(args.collection)
      let doc: Record<string, unknown>
      try {
        doc = await loadDraft(req, collection, String(args.id))
      } catch (error) {
        return fail(errorMessage(error))
      }
      const site = siteOf(req)
      const absolute = (path: string | null | undefined) =>
        !path ? undefined : /^https?:\/\//.test(path) ? path : `${site}${path.startsWith('/') ? '' : '/'}${path}`

      const url = absolute(documentPath(options.collections[collection]?.url, doc))
      const previewUrl = absolute(await draftPreviewPath(req, collection, doc))
      const adminRoute = req.payload.config.routes?.admin ?? '/admin'
      return text({
        ...(url ? { url } : {}),
        ...(previewUrl ? { previewUrl } : {}),
        editorUrl: `${site}${builderViewPath(adminRoute, collection, String(doc.id))}`,
        ...(doc._status ? { status: doc._status } : {}),
        ...(doc._status === 'draft' ? { note: 'Changes are saved as a draft. The public url shows them after publishing.' } : {}),
      })
    },
  }

  return [getLayout, applyOperationsTool, validateLayoutTool, getPreviewUrl]
}
