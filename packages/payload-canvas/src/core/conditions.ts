// Field conditions that survive JSON. Payload's `admin.condition` is a function, so it never
// reaches the admin client. The builder stores a small JSON rule in
// `admin.custom.builderCondition` instead. The inspector reads it to show or hide a field, and
// validateLayout reads it to skip the required check of a hidden field (Payload does the same).

import { isPlainObject } from './tree'

/**
 * Shows a field only when a sibling field matches. Exactly one test applies, in this order:
 * - `equals`: the sibling equals the value (or one of the values, when it is an array),
 * - `notEquals`: the sibling does not equal the value (or none of the values),
 * - `truthy`: the sibling is truthy (`true`) or falsy (`false`).
 * A sibling that is not there (`undefined`) counts as its field's `defaultValue`. A cleared sibling
 * (`null` or `''`) is tested as it is, as in Payload.
 *
 * `{ any: [...] }` holds when one of its conditions holds, `{ all: [...] }` when every one does.
 */
export type BuilderCondition =
  | {
      field: string
      equals?: unknown
      notEquals?: unknown
      truthy?: boolean
    }
  | { any: BuilderCondition[] }
  | { all: BuilderCondition[] }

type SiblingField = { name?: string; defaultValue?: unknown }

const isCondition = (value: unknown): value is BuilderCondition =>
  isPlainObject(value) && (typeof value.field === 'string' || [value.any, value.all].some((list) => Array.isArray(list) && list.every(isCondition)))

/** The sibling fields a condition reads. */
export function conditionFields(condition: BuilderCondition): string[] {
  if ('any' in condition) return condition.any.flatMap(conditionFields)
  return 'all' in condition ? condition.all.flatMap(conditionFields) : [condition.field]
}

/** The field's `admin.custom.builderCondition`, or null. */
export function readCondition(field: unknown): BuilderCondition | null {
  if (!isPlainObject(field)) return null
  const admin = field.admin
  const custom = isPlainObject(admin) ? admin.custom : undefined
  const condition = isPlainObject(custom) ? custom.builderCondition : undefined
  return isCondition(condition) ? condition : null
}

const matches = (value: unknown, expected: unknown) => (Array.isArray(expected) ? expected.includes(value) : value === expected)

/** True when the condition holds for these sibling values. */
export function conditionMet(
  condition: BuilderCondition,
  siblings: Record<string, unknown>,
  siblingFields: readonly SiblingField[] = [],
): boolean {
  if ('any' in condition) return condition.any.some((one) => conditionMet(one, siblings, siblingFields))
  if ('all' in condition) return condition.all.every((one) => conditionMet(one, siblings, siblingFields))
  let value = siblings[condition.field]
  if (value === undefined) {
    const fallback = siblingFields.find((f) => f.name === condition.field)?.defaultValue
    if (typeof fallback !== 'function') value = fallback
  }
  if ('equals' in condition) return matches(value, condition.equals)
  if ('notEquals' in condition) return !matches(value, condition.notEquals)
  if (typeof condition.truthy === 'boolean') return Boolean(value) === condition.truthy
  return true
}

// ---------------------------------------------------------------------------
// Reading simple `admin.condition` functions
// ---------------------------------------------------------------------------

const IDENT = '[A-Za-z_$][\\w$]*'
const LITERAL = `'(?:[^'\\\\]|\\\\.)*'|"(?:[^"\\\\]|\\\\.)*"|true|false|null|-?\\d+(?:\\.\\d+)?`

function parseLiteral(source: string): { ok: true; value: unknown } | { ok: false } {
  const text = source.trim()
  if (text === 'true') return { ok: true, value: true }
  if (text === 'false') return { ok: true, value: false }
  if (text === 'null') return { ok: true, value: null }
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return { ok: true, value: Number(text) }
  const quote = text[0]
  if ((quote === "'" || quote === '"') && text.endsWith(quote)) {
    const inner = text.slice(1, -1)
    return { ok: true, value: inner.replace(/\\(.)/g, '$1') }
  }
  return { ok: false }
}

/** The second parameter of a function's source: a name, or the names of a flat destructuring. */
function siblingParam(source: string): { name: string } | { names: string[] } | null {
  // Arrow functions, `function (…)` and method shorthand (`condition(…) { … }`).
  const match = /^\s*(?:async\s*)?(?:function\b[^(]*|[A-Za-z_$][\w$]*\s*)?\(([^)]*)\)/.exec(source)
  if (!match) return null
  const params: string[] = []
  let depth = 0
  let current = ''
  for (const char of match[1]) {
    if (char === '{' || char === '[') depth++
    if (char === '}' || char === ']') depth--
    if (char === ',' && depth === 0) {
      params.push(current.trim())
      current = ''
      continue
    }
    current += char
  }
  params.push(current.trim())
  const second = params[1]
  if (!second) return null
  if (new RegExp(`^${IDENT}$`).test(second)) return { name: second }
  const destructured = /^\{([^}]*)\}$/.exec(second)
  if (!destructured) return null
  const names = destructured[1].split(',').map((part) => part.trim()).filter(Boolean)
  return names.every((name) => new RegExp(`^${IDENT}$`).test(name)) ? { names } : null
}

/** The returned expression of an arrow function or a function with a single `return`. */
function bodyExpression(source: string): string | null {
  const arrow = source.indexOf('=>')
  let body = arrow >= 0 ? source.slice(arrow + 2).trim() : source.slice(source.indexOf('{')).trim()
  if (body.startsWith('{')) {
    const inner = body.slice(1, body.lastIndexOf('}')).trim()
    const ret = /^return\s+([\s\S]*?);?$/.exec(inner)
    if (!ret) return null
    body = ret[1]
  }
  body = body.replace(/;\s*$/, '').trim()
  while (body.startsWith('(') && body.endsWith(')')) body = body.slice(1, -1).trim()
  return body
}

/**
 * Turns a simple Payload `admin.condition` function into a JSON rule, or returns null.
 * Understands conditions on a sibling field, written with the second parameter (`siblingData`):
 * `(_, s) => s?.type === 'custom'`, `!==`, `==`, `!=`, the value on either side, `!!s?.text`,
 * `Boolean(s.text)`, `s?.enableLink`, `!s?.text`, and `(_, { type }) => type === 'x'`.
 * Minified code works too. Anything else (document data, user, several tests) returns null.
 */
export function conditionFromFunction(fn: unknown): BuilderCondition | null {
  if (typeof fn !== 'function') return null
  const source = Function.prototype.toString.call(fn)
  const param = siblingParam(source)
  const body = param ? bodyExpression(source) : null
  if (!param || !body) return null

  // The sibling field reference: `s?.x`, `s.x`, `s?.['x']`, `s && s.x`, or a destructured name.
  const access =
    'name' in param
      ? `(?:${escape(param.name)}\\s*&&\\s*)?${escape(param.name)}\\s*(?:\\?\\.\\s*(${IDENT})|\\.\\s*(${IDENT})|\\??\\.?\\s*\\[\\s*['"](${IDENT})['"]\\s*\\])`
      : `(${param.names.map(escape).join('|')})`
  const groups = 'name' in param ? 3 : 1

  const compare = new RegExp(`^${access}\\s*(===|!==|==|!=)\\s*(${LITERAL})$`).exec(body)
  if (compare) {
    const literal = parseLiteral(compare[groups + 2])
    if (!literal.ok) return null
    const field = fieldOf(compare, 1)
    return compare[groups + 1].startsWith('!') ? { field, notEquals: literal.value } : { field, equals: literal.value }
  }
  const reversed = new RegExp(`^(${LITERAL})\\s*(===|!==|==|!=)\\s*${access}$`).exec(body)
  if (reversed) {
    const literal = parseLiteral(reversed[1])
    if (!literal.ok) return null
    const field = fieldOf(reversed, 3)
    return reversed[2].startsWith('!') ? { field, notEquals: literal.value } : { field, equals: literal.value }
  }
  const truthy = new RegExp(`^(!!|!|Boolean\\()?\\s*${access}\\s*\\)?$`).exec(body)
  if (truthy) {
    const prefix = truthy[1] ?? ''
    if (prefix === 'Boolean(' !== body.endsWith(')')) return null
    return { field: fieldOf(truthy, 2), truthy: prefix !== '!' }
  }
  return null
}

/** The first non-empty capture group from `from` on (the sibling field name). */
function fieldOf(match: RegExpExecArray, from: number): string {
  return match.slice(from, from + 3).find(Boolean) ?? ''
}

function escape(text: string): string {
  return text.replace(/[$]/g, '\\$')
}

/**
 * A copy of a field config whose simple `admin.condition` functions (also in nested fields) are
 * JSON rules in `admin.custom.builderCondition`, so the inspector can show and hide the field.
 * A field that has a rule already keeps it. A field with nothing to change (also inside) is
 * returned as it is: the field registry finds fields by object, so converting twice is safe. For
 * document fields the inspector edits (regions with `panel`); `fromPayloadBlocks` does the same
 * for block fields.
 */
export function withBuilderConditions<T>(field: T, onUnsupported?: (name: string) => void): T {
  if (!isPlainObject(field)) return field
  const out: Record<string, unknown> = { ...field }
  let changed = false
  const admin = isPlainObject(field.admin) ? field.admin : null
  if (admin && typeof admin.condition === 'function' && !readCondition(field)) {
    const condition = conditionFromFunction(admin.condition)
    if (condition) {
      out.admin = { ...admin, custom: { ...(isPlainObject(admin.custom) ? admin.custom : {}), builderCondition: condition } }
      changed = true
    } else onUnsupported?.(typeof field.name === 'string' ? field.name : String(field.type ?? 'field'))
  }
  const nested = (list: unknown[]) => {
    const next = list.map((f) => withBuilderConditions(f, onUnsupported))
    if (next.every((f, i) => f === list[i])) return list
    changed = true
    return next
  }
  if (Array.isArray(field.fields)) out.fields = nested(field.fields)
  if (Array.isArray(field.tabs)) out.tabs = nested(field.tabs)
  // A blocks field: the fields of each of its blocks.
  if (Array.isArray(field.blocks)) {
    out.blocks = field.blocks.map((b) => {
      if (!isPlainObject(b) || !Array.isArray(b.fields)) return b
      const fields = nested(b.fields)
      return fields === b.fields ? b : { ...b, fields }
    })
  }
  return (changed ? out : field) as T
}

/**
 * Block definitions whose fields carry their simple `admin.condition` functions as JSON rules
 * (`withBuilderConditions`), so the inspector shows and hides them. The functions themselves do not
 * reach the browser. `onUnsupported` gets each condition that cannot become a rule (block type and
 * field name): that field always shows in the inspector. Set `admin.custom.builderCondition` on it.
 */
export function blocksWithBuilderConditions<T extends { type: string; fields?: unknown[] }>(
  blocks: readonly T[],
  onUnsupported?: (block: string, field: string) => void,
): T[] {
  return blocks.map((def) => {
    if (!Array.isArray(def.fields)) return def
    const fields = def.fields.map((f) => withBuilderConditions(f, onUnsupported && ((name) => onUnsupported(def.type, name))))
    return fields.every((f, i) => f === def.fields?.[i]) ? def : { ...def, fields }
  })
}
