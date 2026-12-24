// The checks that read the rendered page: contrast, sizes on a phone, what is wider than the
// screen, names, pictures. Each works on a copy of the page (page.ts) and tries its fix there.

import { contrast, over, readableColor, type Rgba } from './color'
import { blockIdOf, nameOf, shows, type PageCopy } from './page'

const ROOT = '[data-builder-root]'
const rootOf = (page: PageCopy) => page.doc.querySelector(ROOT) ?? page.doc.body

const blockElement = (page: PageCopy, id: string) => page.doc.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`)

// ---------------------------------------------------------------------------
// Contrast
// ---------------------------------------------------------------------------

export type ContrastProblem = {
  blockId: string
  text: string
  ratio: number
  needed: number
  /** The colour that works, tried on the copy. Null when the block's text colour does not change this text. */
  fix: { name: string; token: boolean } | null
  /** Texts with the same two colours have the same key. */
  key: string
}

/** The opaque colour behind an element, or null when a picture or a gradient is there. */
function backgroundOf(el: Element, read: (css: string) => Rgba, win: Window): Rgba | null {
  const box = el.getBoundingClientRect()
  const x = box.left + box.width / 2
  const y = box.top + box.height / 2
  const covers = (other: Element) => {
    const r = other.getBoundingClientRect()
    return r.left <= x && r.right >= x && r.top <= y && r.bottom >= y
  }
  const layers: Rgba[] = []
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = win.getComputedStyle(node)
    if (style.backgroundImage !== 'none') return null
    const color = read(style.backgroundColor)
    if (color.a > 0) layers.push(color)
    if (color.a === 1) break
    // A picture behind the text, placed next to one of the elements around it.
    const parent: Element | null = node.parentElement
    if (!parent) continue
    for (const sibling of parent.children) {
      if (sibling === node) continue
      const media = sibling.matches('img, video, picture, canvas') ? [sibling] : [...sibling.querySelectorAll('img, video, canvas')]
      if (media.some(covers)) return null
      if (win.getComputedStyle(sibling).position === 'absolute' && covers(sibling)) return null
    }
  }
  return layers.reduceRight<Rgba>((under, layer) => over(layer, under), { r: 255, g: 255, b: 255, a: 1 })
}

/** Texts that are hard to read (WCAG AA: 4.5 to 1, large text 3 to 1). */
export function contrastProblems(page: PageCopy, read: (css: string) => Rgba, tokens: readonly { name: string; value: string }[]): ContrastProblem[] {
  const { doc, win } = page
  const out: ContrastProblem[] = []
  const seen = new Set<Element>()
  // The colours as they are at an element: a colour scheme around it gives the same names other colours.
  const palettes = new Map<Element, { name: string; color: Rgba }[]>()
  const paletteAt = (place: Element) => {
    const known = palettes.get(place)
    if (known) return known
    const probe = doc.createElement('span')
    place.append(probe)
    const palette = tokens.flatMap(({ name, value }) => {
      // The token's value: the page's CSS has variables only for the colours it uses.
      probe.style.color = ''
      probe.style.color = value
      if (!probe.style.color) return []
      const color = read(win.getComputedStyle(probe).color)
      return color.a === 1 ? [{ name, color }] : []
    })
    probe.remove()
    palettes.set(place, palette)
    return palette
  }
  const walker = doc.createTreeWalker(rootOf(page), NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement
    const text = (node.nodeValue ?? '').trim()
    if (!el || text.length < 2 || seen.has(el)) continue
    seen.add(el)
    const blockId = blockIdOf(el)
    if (!blockId || !shows(el) || el.closest('[aria-hidden="true"], [disabled], svg')) continue
    const style = win.getComputedStyle(el)
    const color = read(style.color)
    if (color.a === 0 || style.backgroundClip === 'text') continue
    const background = backgroundOf(el, read, win)
    if (!background) continue
    const size = Number.parseFloat(style.fontSize)
    const needed = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5
    // The opacity of the elements around it counts too.
    let opacity = 1
    for (let up: Element | null = el; up; up = up.parentElement) opacity *= Number(win.getComputedStyle(up).opacity)
    const ratio = contrast(over({ ...color, a: color.a * opacity }, background), background)
    if (ratio >= needed - 0.05) continue
    const scheme = el.closest('[data-scheme]') ?? rootOf(page)
    const better = opacity < 1 ? null : readableColor(over(color, background), background, needed, paletteAt(scheme))
    const block = blockElement(page, blockId)
    let fix: ContrastProblem['fix'] = null
    if (better && block) {
      // Tried on the copy: a text with a colour of its own (a part, a link in rich text) stays as it is.
      const before = block.style.cssText
      block.style.setProperty('color', `rgb(${better.color.r} ${better.color.g} ${better.color.b})`)
      if (contrast(read(win.getComputedStyle(el).color), background) >= needed - 0.05) fix = { name: better.name, token: better.token }
      block.style.cssText = before
    }
    out.push({ blockId, text, ratio, needed, fix, key: `${style.color}|${background.r},${background.g},${background.b}|${needed}|${scheme.getAttribute('data-scheme') ?? ''}` })
  }
  return out
}

// ---------------------------------------------------------------------------
// Phones
// ---------------------------------------------------------------------------

export type OverflowFix = 'width' | 'columns' | 'wrap' | 'words' | 'scroll'
export type OverflowProblem = { blockId: string; by: number; fix: OverflowFix | null }

/** What each fix does, as CSS on the copy. overflowOps in rules.ts writes the classes. */
const TRIES: Record<OverflowFix, (el: HTMLElement) => void> = {
  columns: (el) => el.style.setProperty('grid-template-columns', 'minmax(0, 1fr)', 'important'),
  wrap: (el) => el.style.setProperty('flex-wrap', 'wrap', 'important'),
  width: (el) => {
    el.style.setProperty('max-width', '100%', 'important')
    el.style.setProperty('min-width', '0', 'important')
  },
  words: (el) => {
    el.style.setProperty('overflow-wrap', 'anywhere', 'important')
    el.style.setProperty('min-width', '0', 'important')
  },
  scroll: (el) => {
    el.style.setProperty('overflow-x', 'auto', 'important')
    el.style.setProperty('max-width', '100%', 'important')
  },
}

function triesFor(el: HTMLElement, win: Window): OverflowFix[] {
  const { display } = win.getComputedStyle(el)
  if (display.includes('grid')) return ['columns', 'width']
  if (display.includes('flex')) return ['wrap', 'width', 'scroll']
  return el.querySelector('table, pre') || el.matches('table, pre') ? ['scroll'] : ['width', 'words']
}

/** Blocks that make the page wider than the phone, with the fix that worked on the copy. */
export function overflowProblems(page: PageCopy): OverflowProblem[] {
  const { doc, win, width } = page
  const root = rootOf(page)
  const tooWide = () => Math.max(doc.documentElement.scrollWidth, doc.body.scrollWidth) - width
  const clipped = (el: Element) => {
    for (let up = el.parentElement; up && up !== doc.body; up = up.parentElement) if (win.getComputedStyle(up).overflowX !== 'visible') return true
    return false
  }
  const out: OverflowProblem[] = []
  const done = new Set<Element>()
  for (let round = 0; round < 12 && tooWide() > 1; round++) {
    const wide = [...root.querySelectorAll<HTMLElement>('[data-block-id]')].filter((el) => !done.has(el) && shows(el) && el.getBoundingClientRect().right > width + 1 && !clipped(el))
    // The outermost block that is too wide is the cause; the blocks inside only follow it.
    const culprit = wide.find((el) => !wide.some((other) => other !== el && other.contains(el))) ?? null
    if (!culprit) break
    done.add(culprit)
    const by = Math.round(culprit.getBoundingClientRect().right - width)
    // Columns that do not fit: the row or grid around the block goes first, because squeezing one
    // cell would leave the others as they are. Then the block itself.
    const parent = culprit.parentElement?.closest<HTMLElement>('[data-block-id]') ?? null
    const row = parent !== null && root.contains(parent) && /grid|flex/.test(win.getComputedStyle(parent).display) && parent.children.length > 1
    const candidates = row ? [parent, culprit] : [culprit, ...(parent && root.contains(parent) ? [parent] : [])]
    let found: OverflowProblem | null = null
    for (const el of candidates) {
      for (const fix of triesFor(el, win)) {
        const before = el.style.cssText
        TRIES[fix](el)
        if (culprit.getBoundingClientRect().right <= width + 1 && el.getBoundingClientRect().right <= width + 1) {
          found = { blockId: el.dataset.blockId!, by, fix }
          break
        }
        el.style.cssText = before
      }
      if (found) break
    }
    out.push(found ?? { blockId: culprit.dataset.blockId!, by, fix: null })
  }
  return out
}

/** Text under 12 px on a phone, by block. */
export function smallTexts(page: PageCopy): Map<string, number> {
  const out = new Map<string, number>()
  const walker = page.doc.createTreeWalker(rootOf(page), NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement
    if (!el || (node.nodeValue ?? '').trim().length < 2 || el.closest('sup, sub, svg, [aria-hidden="true"]')) continue
    const size = Number.parseFloat(page.win.getComputedStyle(el).fontSize)
    const id = blockIdOf(el)
    if (id && size < 11.9 && shows(el)) out.set(id, Math.min(size, out.get(id) ?? size))
  }
  return out
}

/** Links and buttons too small for a finger (WCAG 2.2: 24 by 24 px), by block. Links in a sentence do not count. */
export function smallTargets(page: PageCopy): Map<string, { width: number; height: number }> {
  const out = new Map<string, { width: number; height: number }>()
  for (const el of rootOf(page).querySelectorAll('a[href], button')) {
    const id = blockIdOf(el)
    if (!id || !shows(el) || page.win.getComputedStyle(el).display === 'inline') continue
    const { width, height } = el.getBoundingClientRect()
    if ((width < 24 || height < 24) && el.closest('[data-block-id]') === el) out.set(id, { width: Math.round(width), height: Math.round(height) })
  }
  return out
}

// ---------------------------------------------------------------------------
// Headings, names, pictures
// ---------------------------------------------------------------------------

export type PageHeading = { level: number; blockId: string | null; text: string; size: number }

/** The headings visitors see, in page order (the site's header and footer included). */
export function headingsOf(page: PageCopy): PageHeading[] {
  return [...page.doc.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter(shows).map((el) => ({
    level: Number(el.tagName[1]),
    // A heading inside another block (rich text) is not the block itself.
    blockId: el.getAttribute('data-block-id'),
    text: (el.textContent ?? '').trim(),
    size: Number.parseFloat(page.win.getComputedStyle(el).fontSize),
  }))
}

/** Links and buttons without a name, by block. */
export function unnamedControls(page: PageCopy): { blockId: string; around: string }[] {
  const out = new Map<string, string>()
  for (const el of rootOf(page).querySelectorAll('a[href], button')) {
    const id = blockIdOf(el)
    if (id && shows(el) && !el.closest('[aria-hidden="true"]') && !nameOf(el)) out.set(id, (el.parentElement?.closest('[data-block-id]')?.textContent ?? '').trim().slice(0, 500))
  }
  return [...out].map(([blockId, around]) => ({ blockId, around }))
}

export type PagePicture = { blockId: string; path: string | null; alt: string; inNamedLink: boolean; around: string; top: number; width: number; height: number; eager: boolean }

/** The pictures of the page's blocks, in page order, with their place on this screen. */
export function picturesOf(page: PageCopy): PagePicture[] {
  return [...rootOf(page).querySelectorAll('img')].flatMap((img) => {
    const blockId = blockIdOf(img)
    if (!blockId || !shows(img) || img.closest('[aria-hidden="true"]')) return []
    const rect = img.getBoundingClientRect()
    const link = img.closest('a, button')
    return [
      {
        blockId,
        path: img.closest('[data-builder-image]')?.getAttribute('data-builder-image') ?? null,
        alt: (img.getAttribute('alt') ?? '').trim(),
        inNamedLink: Boolean(link && nameOf(link)),
        around: (img.closest('[data-block-id]')?.parentElement?.closest('[data-block-id]')?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 600),
        top: rect.top + page.win.scrollY,
        width: rect.width,
        height: rect.height,
        eager: img.getAttribute('loading') !== 'lazy',
      },
    ]
  })
}

/** Blocks whose picture did not load: its file is missing or the address is wrong. Read from the canvas, which loads them. */
export function brokenPictures(canvas: Document): Map<string, string> {
  const out = new Map<string, string>()
  for (const img of canvas.querySelectorAll<HTMLImageElement>('[data-builder-root] img')) {
    const id = blockIdOf(img)
    if (id && img.complete && img.naturalWidth === 0 && img.currentSrc) out.set(id, img.alt.trim())
  }
  return out
}

/** The page's own text, in order, without the header and footer around the blocks. */
export function textOf(page: PageCopy): string {
  const parts: string[] = []
  for (const el of rootOf(page).querySelectorAll('h1, h2, h3, h4, p, li, blockquote')) if (shows(el)) parts.push((el.textContent ?? '').replace(/\s+/g, ' ').trim())
  return parts.filter(Boolean).join('\n')
}
