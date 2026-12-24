// Tools of the editor's AI assistant. They work on an IN-MEMORY copy of the layout the user has
// open (the request's layout), never on the database: the editor applies the resulting operations
// and saves as usual. Inputs are validated here, because eager input streaming skips the API's
// own validation.

import { isRichText, richTextToPlain, withoutBoundRequired } from '../core/bindings'
import { contentModeProblem } from '../core/contentMode'
import { createId } from '../core/ids'
import { MOTION_KINDS, MOTION_SPECS, type MotionKind } from '../core/motion'
import { singleBlockJsonSchema } from '../core/schema'
import { indexLayout, isPlainObject, subtreeIds } from '../core/tree'
import { resolveLayoutLocale, stampLocale, untranslatedKeys } from '../core/locale'
import type { BindingField, Block, BlockDefinition, Layout, LocaleSettings, Operation, SectionDefinition } from '../core/types'
import { dataFields, type DataField } from '../core/fields'
import type { AiToolDefinition, AiToolImage } from './types'
import { IMAGE_ASPECT_RATIOS } from './images/shared'
import { IMAGES_NOT_CONFIGURED, type GenerateImageOutcome } from './images/service'
import { validateLayout, type LayoutError } from '../core/validate'
import { resolveOperations, splitLayoutErrors } from '../live/apply'
import { componentListing, isRootParentId, missingContent, sectionInsertOps, sectionToInsert, variantsListing } from '../mcp/shared'
import { findSectionVersion } from '../core/sections'
import { formFieldSlug } from '../forms/blocks'
import type { AgentIntegrations } from '../forms/integrations/agents'
import { FORM_INTEGRATIONS_GUIDE } from '../forms/integrations/guide'
import { createAbTestOps, pickWinnerOps, versionBlocks, type CreateAbTestInput } from '../abtests/agent'
import { AB_GOALS, AB_TEST_BLOCK } from '../abtests/shared'
import { formFieldOps, formFieldsOf, formFieldTypes, FORM_FIELDS_GUIDE, type FormFieldChange } from '../forms/fieldOps'

/** One image (or file) of the media library, as the assistant sees it. */
export type MediaItem = {
  id: string | number
  alt: string | null
  filename: string | null
  url: string | null
  width: number | null
  height: number | null
}

export type ToolEnv = {
  blocks: BlockDefinition[]
  /** The app's sections. Per request, the saved sections the user can read follow them. */
  sections: SectionDefinition[]
  /**
   * Saved sections are on: the section tools exist even without built-in sections, and their
   * schemas take any section id or name (the saved ones differ per request). Default false.
   */
  savedSections?: boolean
  /** Bindable fields per collection. Null when the site has no templates: no getBindingSources tool. */
  bindingSources: Record<string, BindingField[]> | null
  /** Searches the media collection as the request's user. */
  searchMedia: (query: string, limit: number) => Promise<MediaItem[]>
  /**
   * Generates an image and saves it in the media collection as the request's user. Left out: the
   * generateImage tool says that image generation is not set up.
   */
  generateImage?: (input: { prompt: unknown; aspectRatio?: unknown; alt?: unknown }) => Promise<GenerateImageOutcome>
  /** The upload collection images come from and go to. Default "media". */
  mediaCollection?: string
  /** The A/B tests of a layout with their numbers (`describeTests`). Left out: the tests of the page without numbers. */
  abTestResults?: (layout: Layout) => Promise<unknown[]>
  /**
   * The open document is a form (`websiteBuilder({ forms })`): `blocks` are its field types, and
   * the tools are getForm, getBlockSchema and editFormFields (forms/fieldOps.ts).
   */
  form?: boolean
  /** The open form's integrations (forms/integrations/agents.ts). Left out: they are off. */
  formIntegrations?: AgentIntegrations
}

/** Result of one tool call. `ops` is set when the call changed the layout. */
export type ToolOutcome = {
  ok: boolean
  /** Tool result content for the model (JSON text). */
  content: string
  /** Short human summary for the editor, e.g. "Inserted Hero section". */
  summary: string
  ops?: Operation[]
  /** An image the tool made, for the chip's thumbnail. */
  image?: AiToolImage
}

// ---------------------------------------------------------------------------
// Working copy
// ---------------------------------------------------------------------------

function errorKey(error: LayoutError): string {
  return `${error.blockId ?? ''}|${error.code}|${error.message}`
}

/**
 * The layout the assistant edits during one request. Changes are all or nothing per call: a call
 * whose result adds a blocking validation error is rolled back. Errors that were already in the
 * user's layout do not block.
 */
export class Workspace {
  /** The stored layout (every locale). */
  layout: Layout
  readonly #blocks: BlockDefinition[]
  readonly #baseline: Set<string>
  readonly #localization: LocaleSettings | null
  /** The locale the assistant reads and writes. Null without localization. */
  readonly locale: string | null
  /** The user has no design rights: only content changes apply (core/contentMode.ts). */
  readonly contentOnly: boolean

  constructor(
    layout: Layout,
    blocks: BlockDefinition[],
    options: { localization?: LocaleSettings | null; locale?: string | null; contentOnly?: boolean } = {},
  ) {
    this.layout = layout
    this.#blocks = blocks
    this.contentOnly = options.contentOnly === true
    this.#localization = options.localization ?? null
    this.locale = this.#localization ? (options.locale ?? this.#localization.defaultLocale) : null
    this.#baseline = new Set(this.#errors(layout).blocking.map(errorKey))
  }

  /** The layout as the assistant sees it: the locale's values with fallback (the stored layout without localization). */
  get view(): Layout {
    return this.#localization && this.locale ? resolveLayoutLocale(this.layout, this.#blocks, this.#localization, this.locale) : this.layout
  }

  /** How many props show the fallback language in the workspace's locale. */
  untranslatedCount(): number {
    const settings = this.#localization
    if (!settings || !this.locale || this.locale === settings.defaultLocale) return 0
    let count = 0
    for (const entry of indexLayout(this.layout).values()) count += untranslatedKeys(entry.block, this.#blocks, settings, this.locale).length
    return count
  }

  #errors(layout: Layout) {
    return splitLayoutErrors(withoutBoundRequired(validateLayout(layout, this.#blocks, { localization: this.#localization }), layout))
  }

  /**
   * Applies operations. Returns the applied operations (duplicates as inserts) and warnings. Prop
   * updates write the workspace's locale (localized props only), and so do inserted blocks (new
   * content), unless `copies` (a section keeps its own locale data).
   */
  apply(
    ops: unknown[],
    options: { copies?: boolean } = {},
  ): { ok: true; ops: Operation[]; warnings: LayoutError[] } | { ok: false; error: string; errors?: LayoutError[] } {
    const prepared = stampLocale(prepareOps(ops, this.layout) as Operation[], this.locale, this.#localization, { inserts: !options.copies })
    const resolved = resolveOperations(this.layout, prepared, this.#blocks, this.#localization)
    if (!resolved.ok) return { ok: false, error: resolved.error }
    // Content mode: the user's own rights. The live session checks the same rule again.
    const design = this.contentOnly ? contentModeProblem(this.layout, resolved.layout, this.#blocks) : null
    if (design) return { ok: false, error: design }
    const { blocking, warnings } = this.#errors(resolved.layout)
    const added = blocking.filter((e) => !this.#baseline.has(errorKey(e)))
    if (added.length > 0) {
      return { ok: false, error: 'The result would be an invalid layout. Nothing was changed.', errors: added.slice(0, 20) }
    }
    const changed = changedIds(resolved.ops)
    this.layout = resolved.layout
    return { ok: true, ops: resolved.ops, warnings: warnings.filter((w) => w.blockId && changed.has(w.blockId)).slice(0, 20) }
  }
}

/** Fills in ids the model left out: new blocks (and their children) and duplicate copies. */
function prepareOps(ops: unknown[], layout: Layout): unknown[] {
  const used = new Set(indexLayout(layout).keys())
  const fresh = () => {
    let id = createId()
    while (used.has(id)) id = createId()
    used.add(id)
    return id
  }
  const withIds = (value: unknown): unknown => {
    if (!isPlainObject(value)) return value
    const block: Record<string, unknown> = { ...value }
    if (typeof block.id !== 'string' || block.id === '') block.id = fresh()
    else used.add(block.id)
    if (isPlainObject(block.slots)) {
      block.slots = Object.fromEntries(
        Object.entries(block.slots).map(([name, list]) => [name, Array.isArray(list) ? list.map(withIds) : list]),
      )
    }
    return block
  }
  return ops.map((op) => {
    if (!isPlainObject(op)) return op
    if (op.type === 'insert') return { ...op, block: withIds(op.block) }
    if (op.type === 'duplicate' && (typeof op.newId !== 'string' || op.newId === '')) return { ...op, newId: fresh() }
    return op
  })
}

function changedIds(ops: Operation[]): Set<string> {
  const changed = new Set<string>()
  for (const op of ops) {
    if (op.type === 'insert') subtreeIds(op.block).forEach((id) => changed.add(id))
    else if (op.type === 'move' || op.type === 'update') changed.add(op.id)
  }
  return changed
}

const plural = (n: number, noun = 'block') => `${n} ${noun}${n === 1 ? '' : 's'}`

/** "Added 2 fields, updated 1 field" for the form builder. */
function describeFormOps(ops: Operation[]): string {
  return describeOps(ops, 'field')
}

/** "Added 2 blocks, updated 1 block" for the editor. */
export function describeOps(ops: Operation[], noun = 'block'): string {
  const count = { insert: 0, update: 0, move: 0, remove: 0 }
  for (const op of ops) if (op.type in count) count[op.type as keyof typeof count]++
  const parts = [
    count.insert ? `added ${plural(count.insert, noun)}` : '',
    count.update ? `updated ${plural(count.update, noun)}` : '',
    count.move ? `moved ${plural(count.move, noun)}` : '',
    count.remove ? `removed ${plural(count.remove, noun)}` : '',
  ].filter(Boolean)
  const text = parts.join(', ') || 'no changes'
  return text.charAt(0).toUpperCase() + text.slice(1)
}

// ---------------------------------------------------------------------------
// Definitions
// ---------------------------------------------------------------------------

const POSITION_SCHEMA = {
  type: 'object',
  description: 'Where the block goes. index is the FINAL index in the target list; the list length appends.',
  properties: {
    parentId: { type: ['string', 'null'], description: 'Parent block id, or null for the page root.' },
    slot: { type: 'string', description: 'Slot of the parent. Default "children".' },
    index: { type: 'integer', minimum: 0 },
  },
  required: ['parentId', 'index'],
} as const

/** One short text for every tool schema: the shape and the preset names. The system prompt has the details. */
const MOTION_TEXT =
  'Animations: { enter?, hover?, press?, scroll?, loop? }, each kind { preset, ...options }. Presets: ' +
  MOTION_KINDS.map((kind) => `${kind} ${MOTION_SPECS[kind].presets.join('|')}`).join('; ') +
  '. Example: { "enter": { "preset": "fade-up", "stagger": 80 } }.'

const ATTRS_TEXT =
  'HTML attributes { id?, ariaLabel?, ariaHidden?, data?, style? }: style holds CSS variables by name with the two dashes ({ "--paint": "#c2410c" }) that classes read (bg-(--paint)), and a style patch replaces them all; id is an anchor for "#id" links, unique in the layout (letters, digits, - and _, starting with a letter); ariaLabel is the name screen readers read; ariaHidden true hides a decorative block from screen readers; data holds data-* attributes by name without "data-" ({ "morph": "case-1" }), and a data patch replaces them all.'

const VISIBILITY_TEXT =
  'Visibility conditions (templates and list or repeat items only; on a normal page they do nothing) { match?: "all" | "any", conditions: [{ field, operator, value?, valueField?, count? }] }: the block shows only when they match the document. Operators: is_set, is_empty, equals, not_equals, in, not_in (list value), greater_than, greater_than_equal, less_than, less_than_equal, like, contains. valueField compares with another field instead of value. count: true compares the number of items. With match "any", an entry may be a group { all: [conditions] } ("or" of "and" groups). Example: { "conditions": [{ "field": "price", "operator": "greater_than", "value": 100 }] }.'

const PART_CLASS_TEXT =
  'Tailwind classes of the block\'s inner elements, by part name, e.g. { "empty": "col-span-full" }. Only the "parts" listed in the block catalog take them.'

const BLOCK_SCHEMA = {
  type: 'object',
  description:
    'A block: { id?, type, props?, className?, slots?, bindings?, visibility?, hidden?, label?, motion?, attrs?, partClassName? }. Children in slots have the same shape. `label` names the block for editors (e.g. "Hero"); give each top-level section one. Ids you leave out are generated; the tool result lists them.',
  properties: {
    id: { type: 'string' },
    type: { type: 'string' },
    props: { type: 'object' },
    className: { type: 'string' },
    slots: { type: 'object', description: 'Slot name -> array of child blocks.' },
    bindings: { type: 'object' },
    hidden: { type: 'boolean' },
    editableItems: { type: 'boolean', description: 'Content mode: editors without design rights may duplicate, delete and reorder the direct children.' },
    label: { type: 'string', description: 'Name for editors (outline). Never rendered.' },
    motion: { type: 'object', description: MOTION_TEXT },
    attrs: { type: 'object', description: ATTRS_TEXT },
    visibility: { type: 'object', description: VISIBILITY_TEXT },
    partClassName: { type: 'object', description: PART_CLASS_TEXT },
  },
  required: ['type'],
} as const

/**
 * applyOperations as one flat operation object instead of a union (AiToolDefinition.simpleInputSchema).
 * Smaller models (and Gemini schema converters) handle it better. The tool validates and repairs
 * the input either way.
 */
const FLAT_OPERATIONS_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    operations: {
      type: 'array',
      description: 'One or more operations, applied in order.',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['insert', 'move', 'remove', 'duplicate', 'update'] },
          id: { type: 'string', description: 'The block to move, remove, duplicate or update.' },
          block: { type: 'object', description: 'insert only: the new block { type, props?, className?, slots? }.' },
          to: {
            type: 'object',
            description: 'insert and move: { parentId, slot?, index }. parentId null means the page root.',
            properties: { parentId: { type: 'string' }, slot: { type: 'string' }, index: { type: 'integer' } },
          },
          props: { type: 'object', description: 'update: props to merge.' },
          unsetProps: { type: 'array', items: { type: 'string' } },
          className: { type: 'string', description: 'update: the FULL class list (replaces all classes).' },
          addClassName: { type: 'string', description: 'update: classes to add, space-separated. Other classes stay.' },
          removeClassName: { type: 'string', description: 'update: classes to remove, space-separated (exact match). Other classes stay.' },
          hidden: { type: 'boolean' },
          editableItems: { type: 'boolean', description: 'Content mode: editors without design rights may duplicate, delete and reorder the direct children.' },
          bindings: { type: 'object' },
          label: { type: ['string', 'null'], description: 'update: name for editors (outline). null removes it.' },
          motion: {
            type: ['object', 'null'],
            description: `insert (inside block) and update: ${MOTION_TEXT} update merges per kind: a kind replaces that kind, null removes it, kinds left out stay. null removes all.`,
          },
          attrs: { type: ['object', 'null'], description: `update: ${ATTRS_TEXT} A key replaces that key, null removes it; attrs: null removes all.` },
          visibility: { type: ['object', 'null'], description: `update: ${VISIBILITY_TEXT} Replaces all conditions; null removes them.` },
          partClassName: { type: 'object', description: `update: ${PART_CLASS_TEXT} Merges per part; null removes a part's classes.` },
          newId: { type: 'string' },
        },
        required: ['type'],
      },
    },
  },
  required: ['operations'],
}

/** The form builder's tools: the same field changes as the MCP tool editFormFields. */
function formToolDefinitions(env: ToolEnv): AiToolDefinition[] {
  const types = env.blocks.map((b) => formFieldSlug(b.type) ?? b.type)
  return [
    {
      name: 'getForm',
      description:
        'Returns the fields of the open form in order (id, type, name, label, required, className (its classes, width included), options, message text, conditions and `shows`, the conditions in words), including your changes so far in this reply.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      strict: true,
    },
    {
      name: 'getBlockSchema',
      description: 'Returns the JSON Schema of the props of one field type. Its block type is "form" plus the type, e.g. "formEmail". Call it when a prop shape is unclear.',
      inputSchema: {
        type: 'object',
        properties: { type: { type: 'string', enum: env.blocks.map((b) => b.type) } },
        required: ['type'],
        additionalProperties: false,
      },
      strict: true,
    },
    {
      // Not strict: `values` and `conditions` are free-form. formFieldOps checks every change.
      name: 'editFormFields',
      description: [
        'Changes the fields of the open form, applied in order, all or nothing. Each change appears in the form builder at once.',
        "Changes: add { type, values?, index? }; update { field, values?, unset? } (merges values; a rename also renames the field in other fields' rules); move { field, index } (final position, 0 = first); remove { field }; setConditions { field, conditions } (null = always show). `field` is the field's name or id.",
        FORM_FIELDS_GUIDE,
      ].join('\n\n'),
      inputSchema: {
        type: 'object',
        properties: {
          changes: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              properties: {
                action: { type: 'string', enum: ['add', 'update', 'move', 'remove', 'setConditions'] },
                type: { type: 'string', enum: types, description: 'add: the field type.' },
                field: { type: 'string', description: "The field's name or id." },
                values: { type: 'object', description: 'add, update: props, e.g. { "label": "Email", "required": true, "className": "sm:w-[calc(50%-0.5rem)]" }. Width is classes (className), never a prop.' },
                unset: { type: 'array', items: { type: 'string' } },
                index: { type: 'integer', minimum: 0 },
                conditions: { type: ['object', 'null'], description: '{ match?: "all" | "any", rules: [{ field, operator, value? }] }' },
              },
              required: ['action'],
            },
          },
        },
        required: ['changes'],
      },
    },
    ...(env.formIntegrations ? integrationToolDefinitions() : []),
  ]
}

function integrationToolDefinitions(): AiToolDefinition[] {
  return [
    {
      name: 'getFormIntegrations',
      description: 'Returns where the open form sends its answers (Slack, Mailchimp, a webhook, …): its integrations, whether each is ready, the services this site offers (`integrationTypes`) and the connections by id and name. Never a key.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      strict: true,
    },
    {
      name: 'listIntegrationChoices',
      description: 'Reads the choices of an integration option from the service, e.g. type "mailchimp", option "audience". Leave `option` out for the service\'s contact fields (the keys of `mapping`).',
      inputSchema: {
        type: 'object',
        properties: { type: { type: 'string' }, option: { type: 'string' }, connection: { type: 'string' }, options: { type: 'object', description: 'The options chosen so far.' } },
        required: ['type'],
      },
    },
    {
      name: 'setFormIntegrations',
      description: `Sets the integrations of the open form. It saves at once, and the user's undo of your reply does not undo it: say so when you use it. Call getFormIntegrations first.\n\n${FORM_INTEGRATIONS_GUIDE}`,
      inputSchema: { type: 'object', properties: { integrations: { type: 'array', items: { type: 'object' } } }, required: ['integrations'] },
    },
  ]
}

/** Tool definitions in a fixed order (the order is part of the cached prompt prefix). */
export function toolDefinitions(env: ToolEnv): AiToolDefinition[] {
  if (env.form) return formToolDefinitions(env)
  const types = env.blocks.map((b) => b.type)
  const saved = env.savedSections === true
  const sectionIds = env.sections.map((s) => s.id)
  // With saved sections the ids and categories differ per request: no enums (the tools check the input).
  const categories = saved ? [] : [...new Set(env.sections.map((s) => s.category).filter((c): c is string => Boolean(c)))]
  const tools: AiToolDefinition[] = [
    {
      name: 'getLayout',
      description:
        'Returns the current layout of the open page, including your changes so far in this reply. Call it when you need block ids or classes after several changes; the <editor_context> block already has the layout as it was when the user wrote.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      strict: true,
    },
    {
      name: 'getBlockSchema',
      description:
        'Returns the JSON Schema of one block type: its props (with exact value shapes, e.g. links and rich text), className and slots. Call it before you write props whose shape the block catalog does not show.',
      inputSchema: {
        type: 'object',
        properties: { type: { type: 'string', enum: types, description: 'Block type.' } },
        required: ['type'],
        additionalProperties: false,
      },
      strict: true,
    },
  ]
  if (env.sections.length > 0 || saved) {
    tools.push(
      {
        name: 'listSections',
        description:
          'Lists the ready-made sections. The system prompt already has their outlines; call this with full: true when you need the exact block JSON of sections before inserting or copying from them.' +
          (saved ? ' The list also has the sections people saved on this site (saved: true, id "saved:<id>").' : ''),
        inputSchema: {
          type: 'object',
          properties: {
            category: { type: 'string', ...(categories.length > 0 ? { enum: categories } : {}), description: 'Only this category.' },
            full: { type: 'boolean', description: 'Include the full block JSON. Default false.' },
          },
          additionalProperties: false,
        },
        strict: true,
      },
      {
        name: 'insertSection',
        description:
          'Inserts a ready-made or saved section into the open page. Use it to add whole page parts (hero, features, pricing, call to action, footer …). All ids are new; the result returns the inserted blocks with their ids, so you can adjust their text and classes with applyOperations "update" right away. Default position: the end of the page.',
        inputSchema: {
          type: 'object',
          properties: {
            sectionId: saved
              ? { type: 'string', description: 'A section catalog id, a saved section id ("saved:<id>") or a section name.' }
              : { type: 'string', enum: sectionIds, description: 'Section id from the section catalog.' },
            variant: { type: ['string', 'null'], description: 'A variant id the catalog lists under the section (e.g. "split"), or null for the section itself.' },
            parentId: { type: ['string', 'null'], description: 'Parent block id, or null for the page root.' },
            slot: { type: ['string', 'null'], description: 'Slot of the parent, or null for "children".' },
            index: { type: ['integer', 'null'], description: 'Final index in the target list, or null to append.' },
            ...(saved
              ? {
                  values: {
                    type: ['array', 'null'],
                    description:
                      'Components only (component: true in listSections): values for this copy. Text and rich text as text, an image as its upload id, a link as a URL, visible as true or false. Left out: the default.',
                    items: {
                      type: 'object',
                      properties: {
                        name: { type: 'string', description: 'Property name from listSections.' },
                        value: { type: ['string', 'number', 'boolean', 'null'] },
                      },
                      required: ['name', 'value'],
                      additionalProperties: false,
                    },
                  },
                  linked: {
                    type: ['boolean', 'null'],
                    description: 'Saved sections only. true: a copy that stays in sync (default for components). false: plain blocks. null: the default.',
                  },
                }
              : {}),
          },
          required: ['sectionId'],
          additionalProperties: false,
        },
        strict: true,
      },
    )
  }
  tools.push(
    {
      // Not strict: blocks nest (recursive) and props are free-form, which strict schemas cannot
      // express. The tool validates every operation and the resulting layout instead.
      name: 'applyOperations',
      description: [
        'Edits the open page with a list of operations, applied in order, all or nothing. Use it for every change other than inserting a whole section.',
        'Operations:',
        '- insert { block, to }: add a block (with children) at a position.',
        '- move { id, to }: move a block (with children).',
        '- remove { id }: delete a block and its children.',
        '- duplicate { id, newId? }: copy a block right after itself.',
        '- update { id, props?, unsetProps?, className?, addClassName?, removeClassName?, hidden?, bindings?, visibility?, label?, motion?, attrs?, partClassName? }: props and bindings are merged (shallow); className REPLACES all classes, so send the full list; null removes it; addClassName and removeClassName (space-separated) add or remove single classes and keep the rest; a null binding removes that binding; visibility replaces all conditions (null removes them); label renames the block for editors (null removes it); motion merges per kind (a kind you send replaces that kind, null removes a kind, null alone removes all animations); attrs (HTML id, ariaLabel, ariaHidden, data) merges per key, null removes a key; partClassName merges per slot (null removes).',
        'Position: { parentId (null = page root), slot? (default "children"), index (final index in the target list) }.',
        'On success the result lists the changed ids and any warnings (e.g. a required prop is empty). On error nothing changes and the error names the failing operation; fix it and call again.',
        'Example (ids come from the layout; block types and props from the block catalog): change a heading, then add a text block after it in the same section:',
        '{"operations":[{"type":"update","id":"b_head01","props":{"text":"Simple pricing"},"className":"text-4xl font-bold"},{"type":"insert","block":{"type":"text","props":{"text":"Pick a plan."}},"to":{"parentId":"b_sect01","slot":"children","index":1}}]}',
      ].join('\n'),
      inputSchema: {
        type: 'object',
        properties: {
          operations: {
            type: 'array',
            minItems: 1,
            items: {
              anyOf: [
                { type: 'object', properties: { type: { const: 'insert' }, block: BLOCK_SCHEMA, to: POSITION_SCHEMA }, required: ['type', 'block', 'to'] },
                { type: 'object', properties: { type: { const: 'move' }, id: { type: 'string' }, to: POSITION_SCHEMA }, required: ['type', 'id', 'to'] },
                { type: 'object', properties: { type: { const: 'remove' }, id: { type: 'string' } }, required: ['type', 'id'] },
                { type: 'object', properties: { type: { const: 'duplicate' }, id: { type: 'string' }, newId: { type: 'string' } }, required: ['type', 'id'] },
                {
                  type: 'object',
                  properties: {
                    type: { const: 'update' },
                    id: { type: 'string' },
                    props: { type: 'object', description: 'Merged into the existing props.' },
                    unsetProps: { type: 'array', items: { type: 'string' } },
                    className: { type: ['string', 'null'], description: 'Replaces ALL classes.' },
                    addClassName: { type: 'string', description: 'Classes to add, space-separated. Other classes stay.' },
                    removeClassName: { type: 'string', description: 'Classes to remove, space-separated (exact match). Other classes stay.' },
                    hidden: { type: 'boolean' },
                    editableItems: { type: 'boolean' },
                    bindings: { type: 'object', description: 'Prop path -> document field path; null removes.' },
                    label: { type: ['string', 'null'], description: 'Name for editors. null removes it.' },
                    motion: {
                      type: ['object', 'null'],
                      description: `${MOTION_TEXT} Merges per kind: a kind replaces that kind, null removes it, kinds left out stay. null removes all.`,
                    },
                    attrs: { type: ['object', 'null'], description: `${ATTRS_TEXT} A key replaces that key, null removes it. null removes all.` },
                    visibility: { type: ['object', 'null'], description: `${VISIBILITY_TEXT} Replaces all conditions; null removes them.` },
                    partClassName: { type: 'object', description: `${PART_CLASS_TEXT} Merges per part; null removes a part's classes.` },
                  },
                  required: ['type', 'id'],
                },
              ],
            },
          },
        },
        required: ['operations'],
      },
      simpleInputSchema: FLAT_OPERATIONS_SCHEMA,
    },
    {
      name: 'findBlocks',
      description:
        'Finds blocks in the open page by type and/or text (case-insensitive, searches text props). Use it to locate "the pricing heading" or "all buttons" in a long page. Returns ids, types, positions and the start of the text.',
      inputSchema: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: types, description: 'Only blocks of this type.' },
          text: { type: 'string', description: 'Text the block contains.' },
        },
        additionalProperties: false,
      },
      strict: true,
    },
    {
      name: 'searchMedia',
      description:
        'Searches the media library for images by alt text or file name. Call it before you set an image or upload prop; use the returned id as the prop value. An empty query returns the newest images.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Words from the alt text or file name, e.g. "team" or "office".' },
          limit: { type: 'integer', description: 'Maximum results, 1-20. Default 10.' },
        },
        required: ['query'],
        additionalProperties: false,
      },
      strict: true,
    },
    {
      name: 'generateImage',
      description: [
        'Generates a NEW image from a text prompt with the site\'s image model and saves it in the media library. It costs money and takes 5 to 60 seconds: when an existing image could fit, use searchMedia first. Generate when the user asks for a new or generated image, or when nothing in the library fits.',
        'Write the prompt in English as a concrete visual description: subject, setting, light, mood, style ("studio photo", "flat vector illustration") and composition. Leave out text, letters and logos. Pick aspectRatio for the place: hero or banner 16:9 or 21:9, card 4:3 or 3:2, portrait 3:4, avatar or icon 1:1.',
        'With blockId, the image goes straight into that block\'s image prop (prop: the prop name, when the block has more than one image prop). Without it, set the returned id as the prop value with applyOperations. Returns the media id, url, size and alt text.',
      ].join('\n'),
      inputSchema: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'What the image shows, in detail.' },
          aspectRatio: { type: 'string', enum: [...IMAGE_ASPECT_RATIOS], description: 'Width:height. Default "1:1".' },
          alt: { type: ['string', 'null'], description: 'Short alt text for screen readers, e.g. "Fresh roasted coffee beans in a burlap sack". Default: from the prompt.' },
          blockId: { type: ['string', 'null'], description: 'Put the image into this block (an image block, or any block with an image prop).' },
          prop: { type: ['string', 'null'], description: 'The image prop of that block. Default: its first image prop.' },
        },
        required: ['prompt'],
        additionalProperties: false,
      },
      strict: true,
    },
  )
  if (types.includes(AB_TEST_BLOCK)) {
    tools.push(
      {
        name: 'createAbTest',
        description:
          'Makes an A/B test from blocks of the open page: they become version A, and a copy version B. Returns version B\'s blocks with their new ids: change them next with applyOperations. See A/B TESTS.',
        inputSchema: {
          type: 'object',
          properties: {
            blockIds: { type: 'array', items: { type: 'string' }, description: 'The block to test (a whole section works best), or several that sit next to each other.' },
            name: { type: ['string', 'null'], description: 'A name for people, e.g. "Shorter headline".' },
            goal: { type: ['string', 'null'], enum: [...AB_GOALS, null], description: 'What counts. Default "click": a link or button in the test.' },
            goalPage: { type: ['string', 'null'], description: 'For "visit": the address, e.g. "/thanks".' },
            goalEvent: { type: ['string', 'null'], description: 'For "event": the name the site reports.' },
            goalBlocks: { type: ['array', 'null'], items: { type: 'string' }, description: 'For "block": ids of the blocks to click.' },
          },
          required: ['blockIds'],
          additionalProperties: false,
        },
        strict: true,
      },
      {
        name: 'getAbTestResults',
        description: 'The A/B tests of the open page with their numbers and a "summary" sentence for people. Only the verdict "winner" names a winner.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        strict: true,
      },
      {
        name: 'pickAbTestWinner',
        description: 'Ends an A/B test: the blocks of one version take the place of the test. Only when the user asks for it.',
        inputSchema: {
          type: 'object',
          properties: { testId: { type: 'string', description: 'The id of the abTest block.' }, version: { type: 'string', description: '"A", "B", "C" or "D".' } },
          required: ['testId', 'version'],
          additionalProperties: false,
        },
        strict: true,
      },
    )
  }
  const sourceSlugs = Object.keys(env.bindingSources ?? {})
  if (sourceSlugs.length > 0) {
    tools.push({
      name: 'getBindingSources',
      description:
        'Lists the fields of a collection that block props can bind to (dot paths such as "title", "featuredImage", "author.name"). Call it before you add bindings in a template or a collection list item.',
      inputSchema: {
        type: 'object',
        properties: { collection: { type: 'string', enum: sourceSlugs } },
        required: ['collection'],
        additionalProperties: false,
      },
      strict: true,
    })
  }
  return tools
}

/** Running summaries, shown while the tool input streams in. */
export const RUNNING_SUMMARY: Record<string, string> = {
  getLayout: 'Reading the page',
  getBlockSchema: 'Reading a block schema',
  listSections: 'Looking at sections',
  insertSection: 'Inserting a section',
  applyOperations: 'Editing the page',
  findBlocks: 'Finding blocks',
  searchMedia: 'Searching the media library',
  generateImage: 'Generating an image',
  getBindingSources: 'Reading document fields',
  getForm: 'Reading the form',
  editFormFields: 'Editing the form',
  createAbTest: 'Making an A/B test',
  getAbTestResults: 'Reading the test results',
  pickAbTestWinner: 'Keeping one version',
}

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

function ok(value: unknown, summary: string, ops?: Operation[]): ToolOutcome {
  return { ok: true, content: JSON.stringify(value), summary, ...(ops ? { ops } : {}) }
}

function fail(error: string, summary: string, details?: unknown): ToolOutcome {
  return { ok: false, content: JSON.stringify(details === undefined ? { error } : { error, details }), summary: `${summary}: ${error}` }
}

function optionalString(input: Record<string, unknown>, key: string): string | undefined | Error {
  const value = input[key]
  if (value === undefined || value === null) return undefined
  return typeof value === 'string' ? value : new Error(`"${key}" must be a string`)
}

/** Plain text of a block's props, for search and summaries. */
function blockText(block: Block): string {
  const parts: string[] = []
  const visit = (value: unknown, depth: number) => {
    if (depth > 4) return
    if (typeof value === 'string') parts.push(value)
    else if (isRichText(value)) parts.push(richTextToPlain(value))
    else if (Array.isArray(value)) value.forEach((item) => visit(item, depth + 1))
    else if (isPlainObject(value)) Object.values(value).forEach((item) => visit(item, depth + 1))
  }
  visit(block.props ?? {}, 0)
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

const OP_TYPES = new Set(['insert', 'move', 'remove', 'duplicate', 'update'])

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

const MOTION_KIND_SET = new Set<string>(MOTION_KINDS)

/** The kind whose presets include this name. "fade" and "zoom" exist in more than one kind: enter comes first. */
function kindOfPreset(preset: unknown): MotionKind | undefined {
  if (typeof preset !== 'string') return undefined
  return MOTION_KINDS.find((kind) => MOTION_SPECS[kind].presets.includes(preset))
}

/**
 * Fixes the shapes models send for `motion`: a preset name ("fade-up"), a kind without its kind
 * key ({ preset: "fade-up" }), a kind given as a preset name ({ hover: "lift" }) and a JSON
 * string. Returns the value as it was, and no note, when it needs no fix or cannot be fixed (the
 * operations then give the exact error).
 */
export function repairMotion(value: unknown): { value: unknown; note?: string } {
  const parsed = typeof value === 'string' && value.trim().startsWith('{') ? parseJson(value) : value
  if (typeof parsed === 'string') {
    const preset = parsed.trim()
    const kind = kindOfPreset(preset)
    if (!kind) return { value }
    return { value: { [kind]: { preset } }, note: `"motion" is an object of kinds, e.g. { "${kind}": { "preset": "${preset}" } }.` }
  }
  if (!isPlainObject(parsed)) return { value }
  let changed = parsed !== value
  let out: Record<string, unknown> = { ...parsed }
  if (typeof out.preset === 'string') {
    // A kind without its key. A "kind" or "type" field names it; else the preset name decides.
    const named = [out.kind, out.type].find((k) => typeof k === 'string' && MOTION_KIND_SET.has(k)) as MotionKind | undefined
    const kind = named ?? kindOfPreset(out.preset)
    if (kind) {
      const { kind: _kind, type: _type, ...rest } = out
      out = { [kind]: rest }
      changed = true
    }
  }
  for (const [key, item] of Object.entries(out)) {
    if (!MOTION_KIND_SET.has(key) || typeof item !== 'string') continue
    if (!MOTION_SPECS[key as MotionKind].presets.includes(item)) continue
    out[key] = { preset: item }
    changed = true
  }
  if (!changed) return { value }
  return { value: out, note: '"motion" is an object of kinds, each { "preset": ..., ...options }, e.g. { "enter": { "preset": "fade-up" } }.' }
}

/** Repairs `motion` of a block and of its children. Returns the block (a copy when something changed). */
function repairBlockMotion(block: unknown, fix: (note: string) => void): unknown {
  if (!isPlainObject(block)) return block
  let next: Record<string, unknown> = block
  if (block.motion !== undefined && block.motion !== null) {
    const repaired = repairMotion(block.motion)
    if (repaired.note) {
      fix(repaired.note)
      next = { ...next, motion: repaired.value }
    }
  }
  if (isPlainObject(block.slots)) {
    const slots = Object.fromEntries(
      Object.entries(block.slots).map(([name, list]) => [name, Array.isArray(list) ? list.map((child) => repairBlockMotion(child, fix)) : list]),
    )
    next = { ...next, slots }
  }
  return next
}

/**
 * Fixes the mistakes smaller models make in applyOperations input, and lists what it fixed so the
 * model learns: operations sent as a JSON string or as one object, "op" or "action" instead of
 * "type", position fields next to "to", a root parentId of "root" or "", a block sent as a JSON
 * string, a class list sent as an array, `motion` in a wrong shape (see repairMotion). Returns an error message when there is no operation list.
 */
export function repairOperations(
  input: Record<string, unknown>,
  /** True when the layout has a block with this id: such an id is never the page root. */
  hasBlock?: (id: string) => boolean,
): { ops: unknown[]; notes: string[] } | string {
  const notes: string[] = []
  let list: unknown = input.operations ?? input.ops ?? input.operation
  if (list === undefined && typeof input.type === 'string') {
    list = [input]
    notes.push('Wrap operations in { "operations": [ ... ] }.')
  }
  if (typeof list === 'string') {
    list = parseJson(list)
    if (typeof list !== 'string') notes.push('"operations" was a JSON string. Send a JSON array, not a string.')
  }
  if (isPlainObject(list)) {
    list = [list]
    notes.push('"operations" was one object. Send an array of operations.')
  }
  if (!Array.isArray(list) || list.length === 0) {
    return '"operations" must be a non-empty array, e.g. {"operations":[{"type":"update","id":"b_abc123","props":{"text":"Hi"}}]}'
  }
  const ops = list.map((raw, i) => {
    const value = parseJson(raw)
    if (!isPlainObject(value)) return value
    const op: Record<string, unknown> = { ...value }
    const fix = (note: string) => notes.push(`Operation ${i}: ${note}`)
    const alias = op.op ?? op.action
    if (typeof op.type !== 'string' && typeof alias === 'string') {
      op.type = alias
      delete op.op
      delete op.action
      fix('use "type" for the operation name.')
    }
    if (typeof op.type === 'string' && !OP_TYPES.has(op.type) && OP_TYPES.has(op.type.toLowerCase())) op.type = op.type.toLowerCase()
    if (op.type === 'insert' || op.type === 'move') {
      if (op.to === undefined && ('parentId' in op || 'index' in op)) {
        op.to = { parentId: op.parentId ?? null, ...(op.slot === undefined ? {} : { slot: op.slot }), index: op.index }
        delete op.parentId
        delete op.slot
        delete op.index
        fix('put parentId, slot and index inside "to".')
      }
      const to = parseJson(op.to)
      if (isPlainObject(to)) {
        const position: Record<string, unknown> = { ...to }
        const parent = position.parentId
        if (parent === undefined || (typeof parent === 'string' && isRootParentId(parent, hasBlock))) {
          if (parent !== undefined) fix('use parentId null for the page root.')
          position.parentId = null
        }
        if (typeof position.index === 'string' && /^\d+$/.test(position.index)) position.index = Number(position.index)
        op.to = position
      }
    }
    if (op.type === 'insert' && typeof op.block === 'string') {
      op.block = parseJson(op.block)
      fix('"block" was a JSON string. Send an object.')
    }
    if (op.type === 'insert') {
      // Say each fix once per operation.
      const seen = new Set<string>()
      op.block = repairBlockMotion(op.block, (note) => {
        if (seen.has(note)) return
        seen.add(note)
        fix(note)
      })
    }
    if (op.type === 'update') {
      for (const key of ['className', 'addClassName', 'removeClassName'] as const) {
        const classes = op[key]
        if (!Array.isArray(classes)) continue
        op[key] = classes.filter((c) => typeof c === 'string').join(' ')
        fix(`"${key}" is one string of classes separated by spaces.`)
      }
      if (typeof op.props === 'string') op.props = parseJson(op.props)
      if (op.motion !== undefined && op.motion !== null) {
        const repaired = repairMotion(op.motion)
        if (repaired.note) {
          op.motion = repaired.value
          fix(repaired.note)
        }
      }
    }
    return op
  })
  return { ops, notes }
}

export async function runTool(name: string, rawInput: unknown, workspace: Workspace, env: ToolEnv): Promise<ToolOutcome> {
  const input = isPlainObject(rawInput) ? rawInput : null
  if (!input) return fail('The input must be a JSON object', 'Invalid input', { received: rawInput })

  switch (name) {
    case 'getLayout':
      return ok({ layout: workspace.view }, 'Read the page')

    case 'getForm':
      return ok({ fields: formFieldsOf(workspace.view), fieldTypes: formFieldTypes(env.blocks) }, 'Read the form')

    case 'editFormFields': {
      const changes = parseJson(input.changes)
      if (!Array.isArray(changes) || changes.length === 0) return fail('`changes` must be a non-empty list', 'Edit failed')
      const planned = formFieldOps(workspace.layout, changes as FormFieldChange[], env.blocks)
      if (!planned.ok) return fail(planned.error, 'Edit failed')
      const result = workspace.apply(planned.ops)
      if (!result.ok) return fail(result.error, 'Edit failed', result.errors)
      return ok(
        {
          ok: true,
          fields: formFieldsOf(workspace.view),
          ...(planned.notes.length > 0 ? { notes: planned.notes } : {}),
          ...(result.warnings.length > 0 ? { warnings: result.warnings } : {}),
        },
        describeFormOps(result.ops),
        result.ops,
      )
    }

    case 'getFormIntegrations': {
      if (!env.formIntegrations) return fail('Form integrations are off on this site.', 'Integrations')
      return ok(await env.formIntegrations.read(), 'Read the integrations')
    }

    case 'listIntegrationChoices': {
      if (!env.formIntegrations) return fail('Form integrations are off on this site.', 'Integrations')
      const answer = await env.formIntegrations.choices(input)
      return 'error' in answer ? fail(String(answer.error), 'Integrations') : ok(answer, 'Read the choices of a service')
    }

    case 'setFormIntegrations': {
      if (!env.formIntegrations) return fail('Form integrations are off on this site.', 'Integrations')
      const result = await env.formIntegrations.write(parseJson(input.integrations))
      return 'error' in result ? fail(String(result.error), 'Integrations not saved') : ok(result, 'Saved the integrations')
    }

    case 'getBlockSchema': {
      const def = env.blocks.find((b) => b.type === input.type)
      if (!def) return fail(`Unknown block type "${String(input.type)}"`, 'Block schema', { known: env.blocks.map((b) => b.type) })
      return ok(singleBlockJsonSchema(def, env.blocks), `Read the ${def.label} schema`)
    }

    case 'listSections': {
      const category = optionalString(input, 'category')
      if (category instanceof Error) return fail(category.message, 'Sections')
      const list = env.sections.filter((s) => !category || s.category === category)
      return ok(
        list.map((s) => ({
          id: s.id,
          label: s.label,
          ...(s.savedId !== undefined ? { saved: true } : {}),
          ...(s.category ? { category: s.category } : {}),
          ...(input.full === true ? { blocks: s.blocks } : {}),
          ...variantsListing(s, input.full === true),
          ...componentListing(s, env.blocks),
        })),
        `Looked at ${list.length} section${list.length === 1 ? '' : 's'}`,
      )
    }

    case 'insertSection': {
      const variant = typeof input.variant === 'string' ? input.variant : undefined
      const found = typeof input.sectionId === 'string' ? findSectionVersion(env.sections, input.sectionId, variant) : undefined
      if (typeof found === 'string') return fail(found, 'Section not inserted')
      if (!found) {
        const known = env.sections.map((s) => (s.savedId !== undefined ? `${s.id} (${s.label})` : s.id))
        return fail(`Unknown section "${String(input.sectionId)}"`, 'Section not inserted', { known })
      }
      const values = Array.isArray(input.values)
        ? Object.fromEntries(
            input.values.flatMap((entry) => (isPlainObject(entry) && typeof entry.name === 'string' ? [[entry.name, entry.value]] : [])),
          )
        : undefined
      const section = sectionToInsert(found, env.blocks, { values, linked: typeof input.linked === 'boolean' ? input.linked : null })
      if (typeof section === 'string') return fail(section, 'Section not inserted')
      const parentId = optionalString(input, 'parentId')
      const slot = optionalString(input, 'slot')
      if (parentId instanceof Error || slot instanceof Error) return fail('parentId and slot must be strings', 'Section not inserted')
      if (input.index !== undefined && input.index !== null && !Number.isInteger(input.index)) {
        return fail('index must be an integer', 'Section not inserted')
      }
      const ops = sectionInsertOps(workspace.layout, section, {
        parentId: parentId ?? null,
        slot,
        index: typeof input.index === 'number' ? input.index : undefined,
      })
      if (typeof ops === 'string') return fail(ops, `Could not insert ${section.label}`)
      const result = workspace.apply(ops, { copies: true })
      if (!result.ok) return fail(result.error, `Could not insert ${section.label}`, result.errors)
      const inserted = result.ops.flatMap((op) => (op.type === 'insert' ? [op.block] : []))
      const needsContent = missingContent(inserted, env.blocks)
      return ok(
        {
          ok: true,
          section: section.id,
          ...(section.blocks[0]?.section?.variant ? { variant: section.blocks[0].section.variant } : {}),
          inserted,
          ...(needsContent.length > 0 ? { needsContent, needsContentHint: env.generateImage
                  ? 'Empty images render nothing on the site: fill them with generateImage (blockId places the image). Tell the user about other empty fields, such as a form to pick.'
                  : 'Empty images and other empty fields render nothing on the site: tell the user which ones need content.' } : {}),
          ...(result.warnings.length > 0 ? { warnings: result.warnings } : {}),
        },
        `Inserted ${section.label}`,
        result.ops,
      )
    }

    case 'applyOperations': {
      const known = indexLayout(workspace.layout)
      const repaired = repairOperations(input, (id) => known.has(id))
      if (typeof repaired === 'string') return fail(repaired, 'Edit failed')
      const notes = repaired.notes.length > 0 ? { repaired: repaired.notes } : {}
      const result = workspace.apply(repaired.ops)
      if (!result.ok) return fail(result.error, 'Edit failed', result.errors ?? (repaired.notes.length > 0 ? notes : undefined))
      return ok(
        {
          ok: true,
          applied: result.ops.length,
          changedIds: [...changedIds(result.ops)],
          // Generated ids, so the model can target new blocks right away.
          inserted: result.ops.flatMap((op) => (op.type === 'insert' ? [{ id: op.block.id, type: op.block.type, to: op.to }] : [])),
          ...(result.warnings.length > 0 ? { warnings: result.warnings } : {}),
          ...notes,
        },
        describeOps(result.ops),
        result.ops,
      )
    }

    case 'createAbTest': {
      const planned = createAbTestOps(workspace.layout, env.blocks, input as CreateAbTestInput)
      if (!planned.ok) return fail(planned.error, 'No test made')
      const result = workspace.apply(planned.ops, { copies: true })
      if (!result.ok) return fail(result.error, 'No test made', result.errors)
      return ok(
        { ok: true, testId: planned.testId, versionB: { id: planned.versionId, blocks: versionBlocks(planned.ops, planned.versionId) } },
        'Made an A/B test',
        result.ops,
      )
    }

    case 'getAbTestResults':
      return ok({ tests: (await env.abTestResults?.(workspace.layout)) ?? [] }, 'Read the test results')

    case 'pickAbTestWinner': {
      const planned = pickWinnerOps(workspace.layout, env.blocks, input.testId, input.version)
      if (!planned.ok) return fail(planned.error, 'Nothing changed')
      const result = workspace.apply(planned.ops, { copies: true })
      if (!result.ok) return fail(result.error, 'Nothing changed', result.errors)
      return ok({ ok: true, kept: input.version }, `Kept version ${String(input.version)}`, result.ops)
    }

    case 'findBlocks': {
      const type = optionalString(input, 'type')
      const query = optionalString(input, 'text')
      if (type instanceof Error || query instanceof Error) return fail('type and text must be strings', 'Find failed')
      const needle = query?.trim().toLowerCase() ?? ''
      const matches: unknown[] = []
      for (const entry of indexLayout(workspace.view).values()) {
        if (type && entry.block.type !== type) continue
        const text = blockText(entry.block)
        if (needle && !text.toLowerCase().includes(needle)) continue
        matches.push({
          id: entry.block.id,
          type: entry.block.type,
          parentId: entry.parentId,
          slot: entry.slot,
          index: entry.index,
          ...(text ? { text: text.slice(0, 80) } : {}),
          ...(entry.block.className ? { className: entry.block.className } : {}),
          ...(entry.block.motion ? { motion: entry.block.motion } : {}),
        })
        if (matches.length >= 30) break
      }
      return ok({ matches }, `Found ${matches.length} block${matches.length === 1 ? '' : 's'}`)
    }

    case 'searchMedia': {
      const query = optionalString(input, 'query')
      if (query instanceof Error) return fail(query.message, 'Media search failed')
      const limit = typeof input.limit === 'number' && Number.isFinite(input.limit) ? Math.min(20, Math.max(1, Math.round(input.limit))) : 10
      try {
        const items = await env.searchMedia(query?.trim() ?? '', limit)
        return ok({ items }, `Found ${items.length} image${items.length === 1 ? '' : 's'}`)
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error), 'Media search failed')
      }
    }

    case 'generateImage':
      return generateImageTool(input, workspace, env)

    case 'getBindingSources': {
      const fields = env.bindingSources?.[String(input.collection)]
      if (!fields) return fail(`No bindable fields for "${String(input.collection)}"`, 'Fields')
      return ok({ collection: input.collection, fields }, 'Read document fields')
    }

    default:
      return fail(`Unknown tool "${name}"`, 'Unknown tool')
  }
}

// ---------------------------------------------------------------------------
// generateImage
// ---------------------------------------------------------------------------

/** Top-level upload props of a block that take images from the collection. */
function imagePropsOf(def: BlockDefinition, collection: string): DataField[] {
  return dataFields(def.fields as unknown[]).filter((f) => {
    if (f.type !== 'upload') return false
    const to = Array.isArray(f.relationTo) ? f.relationTo : [f.relationTo]
    return to.includes(collection)
  })
}

/** Where a generated image goes: a block's image prop. A string error when the target is wrong. */
function imageTarget(input: Record<string, unknown>, workspace: Workspace, env: ToolEnv): { blockId: string; field: DataField; current: unknown } | null | string {
  const blockId = optionalString(input, 'blockId')
  const prop = optionalString(input, 'prop')
  if (blockId instanceof Error || prop instanceof Error) return 'blockId and prop must be strings'
  if (!blockId) return null
  const block = indexLayout(workspace.layout).get(blockId)?.block
  if (!block) return `Block "${blockId}" not found. Use an id from the layout, or leave blockId out.`
  const def = env.blocks.find((b) => b.type === block.type)
  const collection = env.mediaCollection ?? 'media'
  const fields = def ? imagePropsOf(def, collection) : []
  if (fields.length === 0) return `Block "${blockId}" (${block.type}) has no image prop. Pick an image block, or leave blockId out and place the image with applyOperations.`
  const field = prop ? fields.find((f) => f.name === prop) : fields[0]
  if (!field) return `Block "${blockId}" has no image prop "${prop}". Its image props: ${fields.map((f) => f.name).join(', ')}.`
  return { blockId, field, current: block.props?.[field.name] }
}

/** The prop value for a new upload id: an id, a list with it added, or { relationTo, value }. */
function uploadValue(field: DataField, collection: string, id: string | number, current: unknown): unknown {
  const value = Array.isArray(field.relationTo) ? { relationTo: collection, value: id } : id
  if (!field.hasMany) return value
  return [...(Array.isArray(current) ? current : []), value]
}

async function generateImageTool(input: Record<string, unknown>, workspace: Workspace, env: ToolEnv): Promise<ToolOutcome> {
  if (!env.generateImage) return fail(IMAGES_NOT_CONFIGURED, 'Image generation is not set up')
  // Check the target before the paid call.
  const target = imageTarget(input, workspace, env)
  if (typeof target === 'string') return fail(target, 'Image not generated')
  const outcome = await env.generateImage({ prompt: input.prompt, aspectRatio: input.aspectRatio ?? undefined, alt: input.alt ?? undefined })
  if (!outcome.ok) {
    const summary = outcome.code === 'not_configured' ? 'Image generation is not set up' : 'Image not generated'
    return fail(outcome.message, summary)
  }
  const { media } = outcome
  const image: AiToolImage = { id: media.id, url: media.thumbnailUrl ?? media.url ?? '', alt: media.alt, width: media.width, height: media.height }
  const result: Record<string, unknown> = {
    ok: true,
    media: { id: media.id, collection: media.collection, url: media.url, alt: media.alt, width: media.width, height: media.height, filename: media.filename },
    model: outcome.model,
    seconds: outcome.seconds,
    ...(outcome.cost !== undefined ? { costUsd: outcome.cost } : {}),
    ...(outcome.revisedPrompt ? { revisedPrompt: outcome.revisedPrompt } : {}),
    imagesLeftThisHour: outcome.remainingThisHour,
  }
  if (!target) {
    return { ...ok({ ...result, next: `Set ${JSON.stringify(media.id)} as the image prop of a block with applyOperations "update".` }, 'Generated an image'), image }
  }
  const applied = workspace.apply([
    { type: 'update', id: target.blockId, props: { [target.field.name]: uploadValue(target.field, media.collection, media.id, target.current) } },
  ])
  if (!applied.ok) {
    return {
      ...ok({ ...result, placed: false, placeError: applied.error, next: 'The image is in the media library. Place it with applyOperations.' }, 'Generated an image (not placed)'),
      image,
    }
  }
  return {
    ...ok({ ...result, placed: { blockId: target.blockId, prop: target.field.name } }, 'Generated an image and placed it', applied.ops),
    image,
  }
}
