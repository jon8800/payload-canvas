// Small edits of the app's TypeScript files, for `payload-canvas init`. No parser dependency: the
// scanner only knows what it needs (strings, comments, brackets). When a file does not look as
// expected, a function returns null and `init` prints the change for the developer instead.

const CLOSE: Record<string, string> = { '(': ')', '[': ']', '{': '}' }

/** The index after the string, template literal or comment that starts at `i`, or `i` when none starts there. */
function skipText(code: string, i: number): number {
  const two = code.slice(i, i + 2)
  if (two === '//') {
    const end = code.indexOf('\n', i)
    return end === -1 ? code.length : end
  }
  if (two === '/*') {
    const end = code.indexOf('*/', i + 2)
    return end === -1 ? code.length : end + 2
  }
  const quote = code[i]
  if (quote !== "'" && quote !== '"' && quote !== '`') return i
  for (let at = i + 1; at < code.length; at++) {
    if (code[at] === '\\') at++
    else if (code[at] === quote) return at + 1
  }
  return code.length
}

/** The index of the bracket that closes the one at `open`, or -1. */
export function closingBracket(code: string, open: number): number {
  const stack: string[] = []
  for (let i = open; i < code.length; ) {
    const next = skipText(code, i)
    if (next !== i) {
      i = next
      continue
    }
    const char = code[i]!
    if (CLOSE[char]) stack.push(CLOSE[char])
    else if (char === stack.at(-1)) {
      stack.pop()
      if (stack.length === 0) return i
    }
    i++
  }
  return -1
}

/**
 * Where the value of `key` starts, directly inside the object that opens at `open`. -1 without the
 * key. For the shorthand `{ plugins }` it is the key itself, which is no array: adding a second
 * `plugins` before it would do nothing.
 */
function valueOf(code: string, open: number, key: string): number {
  const end = closingBracket(code, open)
  for (let i = open + 1; i < end; ) {
    const next = skipText(code, i)
    if (next !== i) {
      i = next
      continue
    }
    if (CLOSE[code[i]!]) {
      i = closingBracket(code, i) + 1
      if (i === 0) return -1
      continue
    }
    const found = new RegExp(`^${key}\\s*(:\\s*|(?=[,}]))`).exec(code.slice(i, i + key.length + 40))
    if (found && !/[\w$.]/.test(code[i - 1] ?? '')) return found[1] ? i + found[0].length : i
    i++
  }
  return -1
}

/** The index of the last character between `from` and `to` that is not space or a comment, or -1. */
function lastCode(code: string, from: number, to: number): number {
  let last = -1
  for (let i = from; i < to; ) {
    const next = skipText(code, i)
    if (next !== i) {
      if (code[i] !== '/') last = next - 1
      i = next
      continue
    }
    if (!/\s/.test(code[i]!)) last = i
    i++
  }
  return last
}

/** The indentation of the line that holds `index`. */
function indentAt(code: string, index: number): string {
  const start = code.lastIndexOf('\n', index - 1) + 1
  return /^[ \t]*/.exec(code.slice(start))![0]
}

/** Adds `item` as the last element of the array that starts at `open` (`[`). */
function appendItem(code: string, open: number, item: string): string | null {
  const close = closingBracket(code, open)
  if (close === -1) return null
  const inside = code.slice(open + 1, close)
  const oneLine = !item.includes('\n')
  if (oneLine && !inside.includes('\n')) {
    const list = inside.trim().replace(/,$/, '')
    return `${code.slice(0, open + 1)}${list ? `${list}, ` : ''}${item}${code.slice(close)}`
  }
  const outer = indentAt(code, open)
  const inner = `${outer}  `
  const end = lastCode(code, open + 1, close)
  // The comma goes right after the last element, before a comment that follows it.
  const body = (end === -1 || code[end] === ',' ? inside : `${code.slice(open + 1, end + 1)},${code.slice(end + 1, close)}`).trimEnd()
  const text = item
    .split('\n')
    .map((line) => (line ? inner + line : line))
    .join('\n')
  return `${code.slice(0, open + 1)}${body}\n${text},\n${outer}${code.slice(close)}`
}

/** Adds `item` to the array `key` of the object given to `buildConfig(…)`. Null when the code looks different. */
export function addToConfigArray(code: string, key: 'collections' | 'plugins', item: string): string | null {
  const call = /\bbuildConfig\s*\(\s*\{/.exec(code)
  if (!call) return null
  const open = call.index + call[0].length - 1
  if (closingBracket(code, open) === -1) return null
  const value = valueOf(code, open, key)
  if (value === -1) {
    const indent = `${indentAt(code, call.index)}  `
    const withKey = `${code.slice(0, open + 1)}\n${indent}${key}: [],${code.slice(open + 1)}`
    return appendItem(withKey, withKey.indexOf('[', open), item)
  }
  return code[value] === '[' ? appendItem(code, value, item) : null
}

/** Adds an import line after the last import. An import the file has already stays as it is. */
export function addImport(code: string, line: string): string {
  if (code.includes(line)) return code
  const imports = [...code.matchAll(/^import\b[^;'"]*(?:from\s*)?['"][^'"]+['"];?[ \t]*$/gm)]
  const last = imports.at(-1)
  if (last) {
    const end = last.index + last[0].length
    return `${code.slice(0, end)}\n${line}${code.slice(end)}`
  }
  // No import yet: before the code, but after a directive such as 'use client'.
  const directive = /^\s*(['"])use \w+\1;?\s*\n/.exec(code)?.[0] ?? ''
  return `${directive}${line}\n${code.slice(directive.length)}`
}

/** Puts `element` into the `<head>` of a root layout, with a new `<head>` when it has none. Null without `<body`. */
export function addToHead(code: string, element: string): string | null {
  const end = code.indexOf('</head>')
  if (end !== -1) {
    const indent = indentAt(code, end)
    const lineStart = code.lastIndexOf('\n', end) + 1
    return code.slice(lineStart, end).trim() === ''
      ? `${code.slice(0, lineStart)}${indent}  ${element}\n${code.slice(lineStart)}`
      : `${code.slice(0, end)}${element}${code.slice(end)}`
  }
  const body = code.indexOf('<body')
  if (body === -1) return null
  const indent = indentAt(code, body)
  return `${code.slice(0, body)}<head>\n${indent}  ${element}\n${indent}</head>\n${indent}${code.slice(body)}`
}
