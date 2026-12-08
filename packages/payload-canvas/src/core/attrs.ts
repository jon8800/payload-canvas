// HTML attributes of a block (`Block.attrs`): an id for anchors, an ARIA label and aria-hidden.
// Pure: no React, no Payload. The renderer spreads them through `attributes`.

import type { Block, BlockAttrs, BlockAttrsPatch, BlockElementAttributes, Layout } from './types'

// Local: tree.ts imports this module (normalizeLayout), so it cannot import tree.ts back.
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Letters, digits, "-" and "_", starting with a letter: safe in `#anchor` links and CSS selectors. */
const HTML_ID = /^[A-Za-z][\w-]*$/

/** A `data-*` name without `data-`: lower-case letters, digits and "-", starting with a letter. */
const DATA_NAME = /^[a-z][a-z0-9-]*$/

/** Names the renderer and the canvas use themselves. */
const RESERVED_DATA = /^(block-|builder-|motion|slot)/

/** Why the text cannot be a data attribute name (without `data-`), or null when it can. */
export function dataNameProblem(name: string): string | null {
  if (!DATA_NAME.test(name)) return 'A data attribute name holds only lower-case letters, digits and "-", and starts with a letter.'
  if (RESERVED_DATA.test(name)) return `"data-${name}" is used by the builder. Pick another name.`
  return null
}

/** Checks `attrs.data`: a map of names to strings. Empty values are left out. */
function checkData(value: unknown): Record<string, string> | undefined | string {
  if (!isPlainObject(value)) return 'attrs.data must be an object of names and texts'
  const data: Record<string, string> = {}
  for (const [name, raw] of Object.entries(value)) {
    if (raw === undefined || raw === null || raw === '') continue
    if (typeof raw !== 'string') return `attrs.data.${name} must be a string`
    const problem = dataNameProblem(name)
    if (problem) return `attrs.data "${name}": ${problem}`
    data[name] = raw
  }
  return Object.keys(data).length > 0 ? data : undefined
}

/** A CSS custom property name: two dashes, then letters, digits, "-" and "_". */
const STYLE_NAME = /^--[A-Za-z0-9_-]+$/

/** Characters a custom property value cannot hold: they would end the declaration or the attribute. */
const STYLE_VALUE_BAD = /[;{}<>\n\r]/

/** Why the text cannot be a CSS custom property name, or null when it can. */
export function styleNameProblem(name: string): string | null {
  return STYLE_NAME.test(name) ? null : 'A CSS variable name starts with "--" and holds only letters, digits, "-" and "_".'
}

/** Why the text cannot be a CSS custom property value, or null when it can. */
export function styleValueProblem(value: string): string | null {
  return STYLE_VALUE_BAD.test(value) ? 'A CSS variable value cannot hold ";", "{", "}", "<", ">" or line breaks.' : null
}

/** Checks `attrs.style`: CSS custom property names to values. Empty values are left out. */
function checkStyle(value: unknown): Record<string, string> | undefined | string {
  if (!isPlainObject(value)) return 'attrs.style must be an object of CSS variable names and values'
  const style: Record<string, string> = {}
  for (const [name, raw] of Object.entries(value)) {
    if (raw === undefined || raw === null || raw === '') continue
    if (typeof raw !== 'string') return `attrs.style.${name} must be a string`
    const problem = styleNameProblem(name) ?? styleValueProblem(raw)
    if (problem) return `attrs.style "${name}": ${problem}`
    style[name] = raw.trim()
  }
  return Object.keys(style).length > 0 ? style : undefined
}

/** Why the text cannot be an HTML id, or null when it can. */
export function htmlIdProblem(id: string): string | null {
  if (HTML_ID.test(id)) return null
  return 'An id starts with a letter and holds only letters, digits, "-" and "_".'
}

/**
 * Checks stored or inserted `attrs` and returns them in canonical form: no blank strings, no
 * `ariaHidden: false`, `undefined` when nothing is left. A string is the error message.
 */
export function checkAttrs(value: unknown): BlockAttrs | undefined | string {
  if (value === undefined || value === null) return undefined
  if (!isPlainObject(value)) return 'attrs must be an object'
  const attrs: BlockAttrs = {}
  for (const [key, raw] of Object.entries(value)) {
    if (raw === undefined || raw === null) continue
    if (key === 'id' || key === 'ariaLabel') {
      if (typeof raw !== 'string') return `attrs.${key} must be a string`
      if (!raw.trim()) continue
      if (key === 'id') {
        const problem = htmlIdProblem(raw)
        if (problem) return `attrs.id "${raw}": ${problem}`
      }
      // The label keeps its text as typed: trimming it here would eat the space someone just typed.
      attrs[key] = raw
    } else if (key === 'ariaHidden') {
      if (typeof raw !== 'boolean') return 'attrs.ariaHidden must be a boolean'
      if (raw) attrs.ariaHidden = true
    } else if (key === 'data') {
      const data = checkData(raw)
      if (typeof data === 'string') return data
      if (data) attrs.data = data
    } else if (key === 'style') {
      const style = checkStyle(raw)
      if (typeof style === 'string') return style
      if (style) attrs.style = style
    } else {
      return `Unknown attrs key "${key}". Use id, ariaLabel, ariaHidden, data or style.`
    }
  }
  return Object.keys(attrs).length > 0 ? attrs : undefined
}

/**
 * `attrs` after an update patch: each key given replaces that key, `null` (or "" / false) removes
 * it, keys left out stay. `data` is one key: a patch's `data` replaces the whole map. `patch: null` removes all. Returns the result and the patch that undoes it.
 */
export function patchAttrs(
  before: BlockAttrs | undefined,
  patch: BlockAttrsPatch | null,
): { attrs: BlockAttrs | undefined; inverse: BlockAttrsPatch | null } | string {
  if (patch === null) return { attrs: undefined, inverse: before ? { ...before } : {} }
  if (!isPlainObject(patch)) return '`attrs` must be an object or null'
  const merged: Record<string, unknown> = { ...before }
  const inverse: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    inverse[key] = before?.[key as keyof BlockAttrs] ?? null
    merged[key] = value
  }
  const attrs = checkAttrs(merged)
  if (typeof attrs === 'string') return attrs
  return { attrs, inverse: inverse as BlockAttrsPatch }
}

/**
 * The HTML attributes of `attrs`, for a block's root element. CSS custom properties come as a
 * `style` object (React's form), only when there are some.
 */
export function htmlAttributes(attrs: BlockAttrs | undefined): BlockElementAttributes {
  if (!attrs) return {}
  const out: BlockElementAttributes = {}
  if (attrs.id) out.id = attrs.id
  if (attrs.ariaLabel) out['aria-label'] = attrs.ariaLabel
  if (attrs.ariaHidden) out['aria-hidden'] = 'true'
  for (const [name, value] of Object.entries(attrs.data ?? {})) out[`data-${name}`] = value
  if (attrs.style && Object.keys(attrs.style).length > 0) out.style = { ...attrs.style }
  return out
}

// ---------------------------------------------------------------------------
// Bound attributes: `bindings: { "$attrs.id": "anchor", "$attrs.style.--paint": "colour" }`
// ---------------------------------------------------------------------------

/** The prefix of a binding key that sets an HTML attribute instead of a prop. */
export const ATTRS_BINDING_PREFIX = '$attrs.'

/** True for a binding key that sets an attribute (`$attrs.id`, `$attrs.ariaLabel`, `$attrs.data.<name>`, `$attrs.style.--<name>`). */
export const isAttrsBinding = (key: string): boolean => key.startsWith(ATTRS_BINDING_PREFIX)

/** The attribute a `$attrs.` binding key sets, or the reason it cannot. */
export function attrsBindingTarget(
  key: string,
): { kind: 'id' | 'ariaLabel' } | { kind: 'data' | 'style'; name: string } | { problem: string } {
  const rest = key.slice(ATTRS_BINDING_PREFIX.length)
  if (rest === 'id' || rest === 'ariaLabel') return { kind: rest }
  if (rest.startsWith('data.')) {
    const name = rest.slice('data.'.length)
    const problem = dataNameProblem(name)
    return problem ? { problem } : { kind: 'data', name }
  }
  if (rest.startsWith('style.')) {
    const name = rest.slice('style.'.length)
    const problem = styleNameProblem(name)
    return problem ? { problem } : { kind: 'style', name }
  }
  return { problem: `"${key}" is not an attribute binding. Use $attrs.id, $attrs.ariaLabel, $attrs.data.<name> or $attrs.style.--<name>.` }
}

/**
 * A text as an HTML id: kept when valid, else in lower case with runs of other characters as "-"
 * ("Brand & Strategy" gives "brand-strategy"). Null when nothing valid is left (no letter first).
 */
export function toHtmlId(text: string): string | null {
  const trimmed = text.trim()
  if (!htmlIdProblem(trimmed)) return trimmed
  const slug = trimmed
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug && !htmlIdProblem(slug) ? slug : null
}

/**
 * `attrs` with one bound value set (`$attrs.` key, the value as text). Undefined when the key is
 * not an attribute or the value does not fit it (an id without a letter, a CSS value with ";"):
 * the binding then stays unresolved and the literal attribute stays.
 */
export function withBoundAttr(attrs: BlockAttrs | undefined, key: string, text: string): BlockAttrs | undefined {
  const target = attrsBindingTarget(key)
  if ('problem' in target) return undefined
  const value = text.trim()
  if (!value) return undefined
  switch (target.kind) {
    case 'id': {
      const id = toHtmlId(value)
      return id ? { ...attrs, id } : undefined
    }
    case 'ariaLabel':
      return { ...attrs, ariaLabel: value }
    case 'data':
      return { ...attrs, data: { ...attrs?.data, [target.name]: value } }
    case 'style':
      return styleValueProblem(value) ? undefined : { ...attrs, style: { ...attrs?.style, [target.name]: value } }
  }
}

/** The HTML ids the blocks use (at any depth), each with the id of the block that has it. */
export function htmlIdsOf(blocks: readonly Block[], out = new Map<string, string>()): Map<string, string> {
  for (const block of blocks) {
    if (block.attrs?.id && !out.has(block.attrs.id)) out.set(block.attrs.id, block.id)
    for (const children of Object.values(block.slots ?? {})) htmlIdsOf(children, out)
  }
  return out
}

/** Why the block's subtree cannot join the layout: an HTML id it uses is taken. Null when none is. */
export function htmlIdClash(layout: Layout, block: Block): string | null {
  const taken = htmlIdsOf(layout.blocks)
  for (const [id] of htmlIdsOf([block])) {
    if (taken.has(id)) return `The HTML id "${id}" is already used by block "${taken.get(id)}". Every id is unique in a layout.`
  }
  return null
}

/**
 * The block with every HTML id that `taken` holds removed (at any depth), so a paste, a duplicate
 * or a second copy of a section never repeats an anchor. Unchanged blocks stay the same objects.
 */
export function withoutTakenHtmlIds(block: Block, taken: ReadonlySet<string> | ReadonlyMap<string, unknown>): Block {
  let next = block
  if (block.attrs?.id && taken.has(block.attrs.id)) {
    const { id: _id, ...rest } = block.attrs
    next = { ...block }
    if (Object.keys(rest).length > 0) next.attrs = rest
    else delete next.attrs
  }
  if (!block.slots) return next
  let changed = false
  const slots: Record<string, Block[]> = {}
  for (const [name, children] of Object.entries(block.slots)) {
    slots[name] = children.map((child) => {
      const copy = withoutTakenHtmlIds(child, taken)
      if (copy !== child) changed = true
      return copy
    })
  }
  return changed ? { ...next, slots } : next
}

/** `attrs.style` as text for the inspector: one `--name: value` per line. */
export function styleText(style: Record<string, string> | undefined): string {
  return Object.entries(style ?? {}).map(([name, value]) => `${name}: ${value}`).join('\n')
}

/**
 * Reads the inspector's text, one `--name: value` (or `--name=value`) per line, into `attrs.style`.
 * Blank lines are skipped. Returns `undefined` for no variables, or the error message.
 */
export function parseStyleText(text: string): Record<string, string> | undefined | string {
  const style: Record<string, string> = {}
  for (const [index, line] of text.split('\n').entries()) {
    if (!line.trim()) continue
    const match = /^\s*([^:=\s]+)\s*[:=]\s*(.*)$/.exec(line)
    if (!match) return `Line ${index + 1}: write --name: value.`
    const name = match[1]!
    const value = match[2]!.trim().replace(/;$/, '')
    const problem = styleNameProblem(name) ?? styleValueProblem(value)
    if (problem) return `Line ${index + 1}: ${problem}`
    style[name] = value
  }
  const checked = checkAttrs({ style })
  if (typeof checked === 'string') return checked
  return checked?.style
}

/** `attrs.data` as text for the inspector: one `name=value` per line. */
export function dataText(data: Record<string, string> | undefined): string {
  return Object.entries(data ?? {}).map(([name, value]) => `${name}=${value}`).join('\n')
}

/**
 * Reads the inspector's text, one `name=value` per line (a leading `data-` is dropped, blank lines
 * are skipped), into `attrs.data`. Returns `undefined` for no attributes, or the error message.
 */
export function parseDataText(text: string): Record<string, string> | undefined | string {
  const data: Record<string, string> = {}
  for (const [index, line] of text.split('\n').entries()) {
    if (!line.trim()) continue
    const equals = line.indexOf('=')
    if (equals < 0) return `Line ${index + 1}: write name=value.`
    const name = line.slice(0, equals).trim().replace(/^data-/, '')
    const problem = dataNameProblem(name)
    if (problem) return `Line ${index + 1}: ${problem}`
    data[name] = line.slice(equals + 1).trim()
  }
  const checked = checkAttrs({ data })
  if (typeof checked === 'string') return checked
  return checked?.data
}
