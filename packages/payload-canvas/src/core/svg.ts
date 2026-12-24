// Makes the code of an SVG from a web page into a file: what an `<img>` or a CSS mask needs, and
// nothing that could run. Pure.

const MAX_LENGTH = 1_000_000

/** Elements that run code or hold another document. They go with their content. */
const REMOVED = ['script', 'foreignObject', 'iframe', 'object', 'embed', 'audio', 'video', 'canvas']
/** What must not be left. The upload is refused then: a part the cleaning did not understand. */
const UNSAFE = /<\s*(?:[\w-]+:)?(?:script|foreignobject|iframe|object|embed)\b|\son[a-z]+\s*=|javascript:|data:text\/html|data:image\/svg|<!entity|@import/i

/** An attribute with its value: `name="…"`, `name='…'`. */
const attribute = (name: string) => new RegExp(`\\s${name}\\s*=\\s*("[^"]*"|'[^']*')`, 'i')
const valueOf = (tag: string, name: string): string | null => attribute(name).exec(tag)?.[1]?.slice(1, -1).trim() ?? null
const pixels = (value: string | null): number | null => (value && /^\d*\.?\d+(px)?$/.test(value) && Number.parseFloat(value) > 0 ? Number.parseFloat(value) : null)

export type SvgFile = { ok: true; svg: string; notes: string[]; /** One colour: it can be an icon in the text colour. */ single: boolean } | { ok: false; error: string }

/**
 * - `color` replaces `currentColor`: a file does not know the text colour of the page around it.
 * - The root gets the namespace, a `viewBox` and a size, which inline SVG often leaves out.
 */
export function svgFile(code: string, options: { color?: string } = {}): SvgFile {
  const start = code.search(/<svg[\s>]/i)
  const end = code.toLowerCase().lastIndexOf('</svg>')
  if (start === -1 || end < start) return { ok: false, error: 'This is not the code of an SVG: it must hold <svg …> … </svg>.' }
  if (code.length > MAX_LENGTH) return { ok: false, error: 'The SVG is larger than 1 MB. Use a PNG or WebP of it instead.' }
  const notes: string[] = []
  let svg = code
    .slice(start, end + 6)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replaceAll('&nbsp;', '&#160;')
  const before = svg
  for (const name of REMOVED) svg = svg.replace(new RegExp(`<${name}\\b[^>]*?(?:/>|>[\\s\\S]*?</${name}\\s*>)`, 'gi'), '')
  svg = svg.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/\s(?:xlink:)?href\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '')
  if (svg !== before) notes.push('Scripts, embedded pages and event handlers were removed.')
  if (UNSAFE.test(svg)) return { ok: false, error: 'The SVG holds code that could run (a script, an event handler or another document) and could not be cleaned. Remove it, or use a PNG.' }

  const color = options.color?.trim()
  if (color && !/^[#\w(),.%/ -]{3,60}$/.test(color)) return { ok: false, error: `"${color}" is not a colour, e.g. "#c2410c".` }
  if (/currentcolor/i.test(svg)) {
    if (color) svg = svg.replace(/currentcolor/gi, color)
    else notes.push('It uses the text colour (currentColor), which is black in a picture. As an icon that is right. For a picture, send it again with `color`.')
  }

  const open = /^<svg\b[^>]*>/i.exec(svg)?.[0]
  if (!open) return { ok: false, error: 'The <svg> tag is not complete.' }
  let root = open.replace(attribute('class'), '')
  const [width, height] = [pixels(valueOf(root, 'width')), pixels(valueOf(root, 'height'))]
  const box = valueOf(root, 'viewBox')?.split(/[\s,]+/).map(Number) ?? null
  const add: string[] = []
  if (!attribute('xmlns').test(root)) add.push('xmlns="http://www.w3.org/2000/svg"')
  if (/xlink:/.test(svg) && !attribute('xmlns:xlink').test(root)) add.push('xmlns:xlink="http://www.w3.org/1999/xlink"')
  const sized = box?.length === 4 && box.every(Number.isFinite) && box[2]! > 0 && box[3]! > 0 ? box : null
  if (!sized) {
    if (!width || !height) return { ok: false, error: 'The <svg> has no viewBox and no width and height, so its size is unknown. Add viewBox="0 0 <width> <height>".' }
    root = root.replace(attribute('viewBox'), '')
    add.push(`viewBox="0 0 ${width} ${height}"`)
  } else if (!width || !height) {
    // "1em" and "100%" mean nothing in a file.
    root = root.replace(attribute('width'), '').replace(attribute('height'), '')
    add.push(`width="${sized[2]}" height="${sized[3]}"`)
  }
  root = root.replace(/^<svg/i, `<svg${add.map((item) => ` ${item}`).join('')}`)
  const out = root + svg.slice(open.length)
  if (/\sclass\s*=/i.test(out) && !/<style\b|\b(?:fill|stroke)\s*[=:]/i.test(out)) notes.push('Shapes have class names, but the page\'s CSS does not reach a file: check their colours.')
  if (/<(?:image|use)\b[^>]*href\s*=\s*["']\s*(?:https?:)?\/\//i.test(out)) notes.push('It loads parts from another address, which a picture cannot do: those parts are missing.')
  const colors = new Set([...out.matchAll(/\b(?:fill|stroke|stop-color)\s*(?:=\s*["']|:)\s*([^"';}]+)/gi)].map(([, value]) => value!.trim().toLowerCase()).filter((value) => value !== 'none' && value !== 'transparent'))
  return { ok: true, svg: out, notes, single: colors.size <= 1 && !/<image\b/i.test(out) }
}

/** "Acme logo" → "acme-logo-k3x9qa.svg" */
export function svgFilename(name: string, id: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
  return `${slug || 'drawing'}-${id}.svg`
}
