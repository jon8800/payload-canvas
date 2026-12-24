// What an agent can build with: the blocks, their schemas and the ready-made sections.

import type { PayloadRequest } from 'payload'
import { z } from 'zod'

import { imageServiceOf } from '../ai/images/service'
import { SECTION_REF_BLOCK } from '../blocks/builtins/sectionRef'
import { classesConfigOf, loadClasses, mergeSiteClasses } from '../classes'
import { COLLECTION_LIST_BLOCK, FIELD_BLOCK, REPEAT_BLOCK } from '../core/bindings'
import { singleBlockJsonSchema } from '../core/schema'
import { findSectionVersion } from '../core/sections'
import { subtreeIds } from '../core/tree'
import { getStyleTokens } from '../css'
import { FORM_BLOCK, FORM_SLOT, FORM_SUBMIT_BLOCK } from '../forms/pageForms'
import { siteCssConfigOf } from '../plugin/siteCss'
import { SCHEMES_NOTE } from '../theme/schemes'
import { themeLookOf, themeSchemesOf, themeVariablesOf, withThemeVariables } from '../theme/server'
import { describeVariables, VARIABLES_NOTE, variableTokens } from '../theme/variables'
import { fail, type McpContext, sectionProblem, sectionsFor, storageOf, text } from './context'
import { BINDINGS_GUIDE, componentListing, describeBlock, layoutGuide, missingContent, missingContentHint, outline, sectionInsertOps, sectionToInsert, variantsListing } from './shared'
import type { BuilderMcpTool } from './types'

/** The long format guide. listBlocks returns it (`guide`), so tool descriptions stay short. */
export const LAYOUT_GUIDE = layoutGuide('listBlocks')

const THEME_NOTE =
  'The site\'s look. Use it through classes: bg-background, text-foreground, bg-primary text-primary-foreground, bg-muted, text-muted-foreground, border-border; font-sans for text. For headings use the site\'s own class for the heading font (listClasses, or a design variable); font-heading works only on sites whose CSS defines it.'

/** The site's own `@utility` classes for `listBlocks`, or nothing without the plugin's CSS config. */
async function siteClassesOf(req: PayloadRequest | undefined): Promise<Record<string, unknown>> {
  const site = req?.payload?.config ? siteCssConfigOf(req.payload) : null
  if (!site) return {}
  const code = await getStyleTokens(await withThemeVariables(req!.payload, site.css))
    .then((tokens) => tokens.siteClasses ?? [])
    .catch(() => [])
  // The editable classes (the classes collection) first; code classes they replace are left out.
  const editable = req && classesConfigOf(req.payload) ? await loadClasses(req).catch(() => []) : []
  const list = mergeSiteClasses(editable, code)
  if (list.length === 0) return {}
  return {
    siteClasses: list.map(({ name, label, group }) => ({ name, ...(label ? { label } : {}), ...(group ? { group } : {}) })),
    siteClassesNote:
      "The site's own classes (its look: type styles, buttons, cards, surfaces). Prefer them in className over rebuilding the same look from utilities." +
      (editable.length > 0 ? ' listClasses shows their styles; upsertClass changes a class for every block that uses it.' : ''),
  }
}

/** The theme's look, design variables and colour schemes for `listBlocks`, or nothing without a theme. */
async function variablesOf(req: PayloadRequest | undefined): Promise<Record<string, unknown>> {
  if (!req?.payload?.config) return {}
  const list = variableTokens(await themeVariablesOf(req.payload))
  const [schemes, look] = await Promise.all([themeSchemesOf(req.payload), themeLookOf(req.payload)])
  return {
    ...(look ? { theme: { ...look, note: THEME_NOTE } } : {}),
    ...(list.length > 0 ? { variables: describeVariables(list), variablesNote: VARIABLES_NOTE } : {}),
    ...(schemes.length > 0 ? { schemes: schemes.map(({ id, label }) => ({ id, label })), schemesNote: SCHEMES_NOTE } : {}),
  }
}

/** listBlocks, getBlockSchema, listSections and insertSection. */
export function libraryTools(context: McpContext): BuilderMcpTool[] {
  const { templateTargets, templatesSlug, blocksFor, sections, collectionArg, idArg, apply, touchedWarnings, allSections } = context

  const listBlocks: BuilderMcpTool = {
    name: 'listBlocks',
    routing: { kind: 'collection', action: 'read' },
    description: [
      'Lists every block type you can use in the layouts of `collection`: label, description, props, slots (which child types they accept), parts and an example, plus the site\'s theme (colors, fonts), own classes and design variables (named colors, sizes and fonts). Call it once before you build or edit a layout: its `guide` is the layout format (block keys, ids, positions, classes, motion presets, HTML attrs, canonical form) and `bindings` the binding and VISIBILITY format.',
      'For whole page parts (hero, features, pricing, call to action, footer), PREFER ready-made sections: listSections, then insertSection. Use single blocks for small additions and edits.',
      'A collection whose layout is its own Payload blocks field holds only the block types listed for it: `rootTypes` go at the page root, the others only in the slots that accept them. Other collections differ: call it again for each collection.',
      `Dynamic blocks: "${FIELD_BLOCK}" shows one field of the current document (templates), "${COLLECTION_LIST_BLOCK}" lists documents of a collection and repeats its "item" slot per document, "${REPEAT_BLOCK}" repeats its "item" slot per row of an array or hasMany field of the current document.`,
      `Forms on pages (when the list has a "${FORM_BLOCK}" block): build a form right on the page. A "${FORM_BLOCK}" block in mode "build" holds its own field blocks (formText, formEmail, formTextarea, formSelect, formRadio, formCheckbox, …), one "${FORM_SUBMIT_BLOCK}" block and layout blocks in its "${FORM_SLOT}" slot. Field blocks and "${FORM_SUBMIT_BLOCK}" go only inside a Form block (at any depth). Each field's \`name\` is unique in its form. The form's settings (title, submitButtonLabel, confirmationType, confirmationMessage, redirect, emails, spamProtection) are props of the Form block. Publishing the page saves the form to the forms collection. Mode "saved" shows an existing form instead (\`form\`: its id).`,
    ].join('\n\n'),
    parameters: { collection: collectionArg },
    handler: async (args, req) => {
      const collection = String(args.collection)
      const storage = storageOf(req, collection)
      return text({
        guide: LAYOUT_GUIDE,
        // A Payload blocks field: only its own block types, and the ones it allows at the page root.
        blocks: blocksFor(req, collection).map(describeBlock),
        ...(storage ? { rootTypes: [...storage.rootTypes] } : {}),
        ...(await siteClassesOf(req)),
        ...(await variablesOf(req)),
        sections: sectionsFor(req, collection, sections).length,
        bindings: BINDINGS_GUIDE,
        ...(templatesSlug ? { templates: { collection: templatesSlug, targets: templateTargets } } : {}),
        next:
          'getBlockSchema for exact prop shapes. listSections for ready-made sections. getLayout to read a page.' +
          (templatesSlug ? ' listTemplates and getBindingSources for templates.' : ''),
      })
    },
  }

  const getBlockSchema: BuilderMcpTool = {
    name: 'getBlockSchema',
    routing: { kind: 'collection', action: 'read' },
    description:
      'Returns the JSON Schema (draft 2020-12) of one block type: its props, className, slots and motion (animations, under $defs.$motion). A slot names the block types it takes: ask again for those you use. Use it to write valid props.',
    parameters: { collection: collectionArg, type: z.string().min(1).describe('Block type from listBlocks.') },
    handler: async (args, req) => {
      const blocks = blocksFor(req, String(args.collection))
      const def = blocks.find((b) => b.type === args.type)
      if (!def) return fail(`Unknown block type "${String(args.type)}". Known types: ${blocks.map((b) => b.type).join(', ')}.`)
      return text(singleBlockJsonSchema(def, blocks))
    },
  }

  const listSections: BuilderMcpTool = {
    name: 'listSections',
    routing: { kind: 'collection', action: 'read' },
    description: [
      'Lists ready-made sections (heroes, features, testimonials, calls to action, contact, footers, …) with an outline of their blocks. Sections are the best way to build a page: insert them with insertSection, then change their text, images and classes with applyOperations "update". Set `full: true` to get the complete block JSON of each section.',
      'A section can come in variants (other versions of the same section, e.g. a split hero): they are listed under it in `variants`. Pick the version that fits the page and pass its id as `variant` to insertSection.',
      'The list also has the sections people saved on this site. They have `saved: true` and an id like "saved:12".',
      'A saved section with `component: true` is a component: insertSection puts in a copy that stays in sync with it, and each copy sets its own `values` for the listed `properties` (text, richText as plain text, image as an upload id, link as a URL or { type, url }, select as one of its option values, checkbox and visible as true/false). A property left out shows its `default`.',
    ].join('\n'),
    parameters: {
      collection: collectionArg,
      category: z.string().optional().describe('Only sections of this category, e.g. "Heroes".'),
      full: z.boolean().optional().describe('Include the full block JSON. Default false.'),
    },
    handler: async (args, req) => {
      const blocks = blocksFor(req, String(args.collection))
      const all = sectionsFor(req, String(args.collection), await allSections(req))
      const list = all.filter((s) => !args.category || s.category === args.category)
      return text({
        categories: [...new Set(all.map((s) => s.category).filter(Boolean))],
        sections: list.map((s) => ({
          id: s.id,
          label: s.label,
          ...(s.savedId !== undefined ? { saved: true } : {}),
          ...(s.category ? { category: s.category } : {}),
          ...(s.description ? { description: s.description } : {}),
          ...(args.full ? { blocks: s.blocks } : { outline: outline(s.blocks).join('\n') }),
          ...variantsListing(s, args.full === true),
          ...componentListing(s, blocks),
        })),
      })
    },
  }

  const insertSection: BuilderMcpTool = {
    name: 'insertSection',
    routing: { kind: 'collection', action: 'update' },
    description: [
      'Inserts a ready-made or saved section (from listSections) into the draft of a document. All block ids are regenerated. Saves a draft about a second later (never publishes). People with the page open in the editor see the section appear live.',
      'Default position: the end of the page. Set parentId/slot/index to insert elsewhere (index = final index in the target list).',
      'Returns the inserted blocks with their NEW ids, and `needsContent`: blocks whose image, form or other upload or relationship is still empty (fill them with generateImage, an existing upload, or findDocument). Then adjust text and classes with applyOperations "update".',
      'Components (`component: true` in listSections) go in as one copy that stays in sync: pass `values` ({ <property name>: value }) for its properties. To change a copy later, "update" its props.values. linked: false inserts plain blocks the page can change freely (values still fill them).',
    ].join('\n'),
    parameters: {
      collection: collectionArg,
      id: idArg,
      sectionId: z
        .string()
        .min(1)
        .describe('The section from listSections: its id (e.g. "hero" or "saved:12") or its exact name.'),
      variant: z.string().optional().describe('A variant id from the section\'s `variants` in listSections, e.g. "split". Leave it out for the section itself.'),
      parentId: z.string().nullable().optional().describe('Parent block id. Default null (page root).'),
      slot: z.string().optional().describe('Slot of the parent. Default "children".'),
      index: z.number().int().min(0).optional().describe('Final index in the target list. Default: append.'),
      values: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('Components only: values for its properties, by property name (see `properties` in listSections).'),
      linked: z
        .boolean()
        .optional()
        .describe('Saved sections only. true: a copy that stays in sync with the saved section (default for components). false: plain blocks.'),
    },
    handler: async (args, req) => {
      const collection = String(args.collection)
      const blocks = blocksFor(req, collection)
      const all = await allSections(req)
      const found = findSectionVersion(all, String(args.sectionId), typeof args.variant === 'string' ? args.variant : undefined)
      if (typeof found === 'string') return fail(found)
      if (!found) {
        const known = sectionsFor(req, collection, all).map((s) => (s.savedId !== undefined ? `${s.id} ("${s.label}")` : s.id))
        return fail(`Unknown section "${String(args.sectionId)}". Known sections: ${known.join(', ') || 'none'}.`)
      }
      // A Payload blocks field: refused before the commit, with the reason (listSections leaves it out).
      const unfit = sectionProblem(req, collection, found.blocks)
      if (unfit) return fail(`Section "${found.label}" cannot go in "${collection}": ${unfit} listSections lists the sections this collection can hold.`)
      const section = sectionToInsert(found, blocks, { values: args.values, linked: typeof args.linked === 'boolean' ? args.linked : null })
      if (typeof section === 'string') return fail(section)
      const result = await apply(req, collection, String(args.id), (layout) =>
        sectionInsertOps(layout, section, {
          parentId: args.parentId as string | null | undefined,
          slot: args.slot as string | undefined,
          index: args.index as number | undefined,
        }),
      )
      if (!result.ok) return fail(result.error, result.errors)
      const inserted = result.ops.flatMap((op) => (op.type === 'insert' ? [op.block] : []))
      const needsContent = missingContent(inserted, blocks)
      const warnings = touchedWarnings(req, collection, result)
      return text({
        ok: true,
        section: section.id,
        ...(section.blocks[0]?.type === SECTION_REF_BLOCK ? { linked: true } : {}),
        ...(section.blocks[0]?.section?.variant ? { variant: section.blocks[0].section.variant } : {}),
        seq: result.seq,
        inserted,
        insertedIds: inserted.flatMap((b) => subtreeIds(b)),
        ...(needsContent.length > 0
          ? { needsContent, needsContentHint: missingContentHint(needsContent, { generateImage: Boolean(imageServiceOf(req.payload)?.adapter) }) }
          : {}),
        ...warnings,
      })
    },
  }

  return [listBlocks, getBlockSchema, listSections, insertSection]
}
