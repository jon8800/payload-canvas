// The arguments that hold blocks and operations, as Zod schemas. The descriptions are prompts:
// keep them exact and complete.

import { z } from 'zod'

import { VISIBILITY_OPERATORS } from '../core/visibility'

/**
 * `motion` is a loose object here: the operations check it (kinds, presets, ranges) and return the
 * exact error, so the spec lives in core/motion.ts only. Layout guide: MOTION.
 */
const motionArg = z.record(z.string(), z.unknown())
const MOTION_HINT =
  'Animations: { enter?, hover?, press?, scroll?, loop? }, each kind { preset, ...options }, e.g. { "enter": { "preset": "fade-up" } } (MOTION in the listBlocks guide).'

/**
 * `visibility` is a loose object here too: the operations check it (core/visibility.ts) and return
 * the exact error. The format is VISIBILITY in the bindings guide (listBlocks).
 */
const visibilityArg = z
  .record(z.string(), z.unknown())
  .describe(
    `{ match?: "all" | "any", conditions: [{ field, operator, value?, valueField?, count? }] }. Operators: ${VISIBILITY_OPERATORS.join(', ')}. Shows the block only when the conditions match the current document: only in templates and in list or repeat items (on a normal page it does nothing). Full format: VISIBILITY in the listBlocks bindings guide.`,
  )

const attrsArg = z
  .object({
    id: z.string().nullable().optional().describe('The element id, for "#id" links. Unique in the layout. Letters, digits, - and _, starting with a letter.'),
    ariaLabel: z.string().nullable().optional().describe('aria-label: the name screen readers read.'),
    ariaHidden: z.boolean().nullable().optional().describe('true: aria-hidden, screen readers skip the block (decorative shapes, repeated links).'),
    data: z
      .record(z.string(), z.string())
      .nullable()
      .optional()
      .describe('data-* attributes by name without "data-": { "morph": "case-1" } renders data-morph="case-1". Lower-case letters, digits and -. Replaces all data attributes; null removes them.'),
    style: z
      .record(z.string(), z.string())
      .nullable()
      .optional()
      .describe('CSS variables by name with the two dashes: { "--paint": "#c2410c" }, read by classes such as bg-(--paint). Values without ;, {, }, < or >. Replaces all variables; null removes them.'),
  })
  .describe('HTML attributes of the block element.')

export const positionSchema = z
  .object({
    parentId: z.string().nullable().describe('Id of the parent block, or null for the page root.'),
    slot: z.string().optional().describe('Slot of the parent. Default "children". The root has only "children".'),
    index: z.number().int().min(0).describe('Final index in the target list. The list length appends.'),
  })
  .describe('Where the block goes.')

export const blockSchema = z
  .object({
    id: z.string().min(1).describe('New unique id, e.g. "b_k3x9qa".'),
    type: z.string().min(1).describe('Block type from listBlocks.'),
    props: z.record(z.string(), z.unknown()).optional(),
    className: z.string().optional().describe('Tailwind classes.'),
    bindings: z.record(z.string(), z.string()).optional().describe('Prop path -> document field path (templates and list items).'),
    slots: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))).optional().describe('Child blocks by slot name. Children have the same shape.'),
    hidden: z.boolean().optional(),
    editableItems: z.boolean().optional().describe('Content mode: true lets editors without design rights duplicate, delete and reorder the direct children of this block (FAQ items, cards). Set it on the list, not the items.'),
    label: z.string().optional().describe('Name for editors, shown in the outline (e.g. "Hero"). Never rendered. Give each top-level section one.'),
    motion: motionArg.optional().describe(MOTION_HINT),
    attrs: attrsArg.optional(),
    visibility: visibilityArg.optional(),
    partClassName: z.record(z.string(), z.string()).optional().describe('Tailwind classes of the block\'s inner elements, by part name. Only the "parts" listed in listBlocks take them.'),
    section: z
      .object({ id: z.string().min(1), variant: z.string().optional() })
      .optional()
      .describe('Set by insertSection on the root block of a ready-made section. Keep it when you copy the block; never set it yourself.'),
  })
  .passthrough()

export const operationSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('insert'), block: blockSchema, to: positionSchema }).describe('Add a block (with its children) at a position.'),
  z.object({ type: z.literal('move'), id: z.string(), to: positionSchema }).describe('Move a block (with its children).'),
  z.object({ type: z.literal('remove'), id: z.string() }).describe('Delete a block and its children.'),
  z
    .object({
      type: z.literal('duplicate'),
      id: z.string(),
      newId: z.string().optional().describe('Id of the copy. Generated when left out. Children get new ids.'),
    })
    .describe('Copy a block right after itself.'),
  z
    .object({
      type: z.literal('update'),
      id: z.string(),
      props: z.record(z.string(), z.unknown()).optional().describe('Merged into the existing props (shallow). Other props stay.'),
      unsetProps: z.array(z.string()).optional().describe('Prop names to delete.'),
      className: z.string().nullable().optional().describe('Replaces ALL classes. Send the full class list. null removes it.'),
      addClassName: z.string().optional().describe('Classes to add, space-separated, e.g. "shadow-lg md:p-8". Other classes stay. Runs after className and removeClassName.'),
      removeClassName: z.string().optional().describe('Classes to remove, space-separated, exact match ("p-4" leaves "md:p-4"). Other classes stay.'),
      hidden: z.boolean().optional(),
      editableItems: z.boolean().optional().describe('Content mode: true lets editors without design rights duplicate, delete and reorder the direct children of this block (FAQ items, cards). Set it on the list, not the items.'),
      label: z.string().nullable().optional().describe('Name for editors (outline). null or "" removes it.'),
      bindings: z
        .record(z.string(), z.string().nullable())
        .optional()
        .describe('Merged into the existing bindings: prop path -> document field path. null removes a binding.'),
      motion: motionArg
        .nullable()
        .optional()
        .describe(`${MOTION_HINT} Merges per kind: a kind you send replaces that kind, null removes a kind, kinds you leave out stay. null removes all motion.`),
      attrs: attrsArg.nullable().optional().describe('HTML attributes. A key replaces that key, null removes it. null removes all.'),
      visibility: visibilityArg.nullable().optional().describe('Visibility conditions (format as in insert). Replaces all conditions; null removes them.'),
      partClassName: z
        .record(z.string(), z.string().nullable())
        .optional()
        .describe('Classes of the block\'s inner elements, by part name (the "parts" in listBlocks). Each part given replaces its classes; null removes them.'),
      locale: z
        .string()
        .optional()
        .describe('Localized documents: the locale whose values `props` and `unsetProps` change (default: the tool\'s `locale`, else the default locale).'),
    })
    .describe('Change a block in place.'),
])
