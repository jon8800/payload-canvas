// A copy of the page to measure: the canvas's own HTML and CSS in a hidden frame of a given width,
// without scripts. The person's canvas never changes size, and a fix can be tried on the copy
// before it is offered.

import type { Rgba } from './color'

export type PageCopy = { doc: Document; win: Window; width: number; close: () => void }

/** The height of the copy's window: a phone's and a laptop's first screen. */
const heightFor = (width: number) => (width < 600 ? 720 : 900)
const LOAD_LIMIT_MS = 4000

function styleTexts(source: Document): string {
  const adopted = [...(source.adoptedStyleSheets ?? [])]
  const inserted = [...source.styleSheets].filter((sheet) => sheet.ownerNode instanceof (source.defaultView as unknown as typeof window).HTMLStyleElement && !sheet.ownerNode.textContent)
  return [...inserted, ...adopted]
    .map((sheet) => {
      try {
        return [...sheet.cssRules].map((rule) => rule.cssText).join('\n')
      } catch {
        return ''
      }
    })
    .join('\n')
}

export async function copyPage(source: Document, width: number): Promise<PageCopy> {
  const root = source.documentElement.cloneNode(true) as HTMLElement
  for (const el of root.querySelectorAll('script, noscript, iframe, link[rel="preload"], link[rel="modulepreload"], base')) el.remove()
  // A placeholder of the editor is not on the site.
  for (const el of root.querySelectorAll('[data-builder-placeholder]')) el.remove()
  for (const el of root.querySelectorAll('video, audio')) {
    el.removeAttribute('autoplay')
    el.setAttribute('preload', 'none')
  }
  const styles = `${styleTexts(source)}\n*,*::before,*::after{transition:none!important;animation:none!important}`
  const frame = document.createElement('iframe')
  frame.tabIndex = -1
  frame.setAttribute('aria-hidden', 'true')
  Object.assign(frame.style, { position: 'fixed', left: '-20000px', top: '0', width: `${width}px`, height: `${heightFor(width)}px`, border: '0', pointerEvents: 'none' })
  document.body.append(frame)
  const doc = frame.contentDocument!
  const loaded = new Promise<void>((resolve) => {
    frame.addEventListener('load', () => resolve(), { once: true })
    setTimeout(resolve, LOAD_LIMIT_MS)
  })
  doc.open()
  doc.write(`<!doctype html>${root.outerHTML}`)
  doc.close()
  const style = doc.createElement('style')
  style.textContent = styles
  doc.head.append(style)
  await loaded
  await Promise.race([doc.fonts?.ready, new Promise((resolve) => setTimeout(resolve, 500))])
  return { doc, win: frame.contentWindow!, width, close: () => frame.remove() }
}

/** The id of the block an element belongs to. */
export const blockIdOf = (el: Element): string | null => el.closest('[data-block-id]')?.getAttribute('data-block-id') ?? null

/** True when the element shows: not hidden, not transparent, with a size. */
export function shows(el: Element): boolean {
  if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
  const rect = el.getBoundingClientRect()
  return rect.width > 1 && rect.height > 1
}

/** The accessible name of a link or a button, close enough to find empty ones. */
export function nameOf(el: Element): string {
  const label = el.getAttribute('aria-label')?.trim()
  if (label) return label
  const by = el.getAttribute('aria-labelledby')
  if (by) {
    const text = by.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '').join(' ').trim()
    if (text) return text
  }
  const parts: string[] = []
  const walk = (node: Node) => {
    if (node.nodeType === 3) parts.push(node.nodeValue ?? '')
    if (node.nodeType !== 1) return
    const child = node as Element
    if (child.getAttribute('aria-hidden') === 'true') return
    if (child.tagName === 'IMG') parts.push(child.getAttribute('alt') ?? '')
    else if (child.tagName === 'svg' || child.tagName === 'SVG') parts.push(child.getAttribute('aria-label') ?? child.querySelector('title')?.textContent ?? '')
    else child.childNodes.forEach(walk)
  }
  el.childNodes.forEach(walk)
  return parts.join(' ').replace(/\s+/g, ' ').trim() || (el.getAttribute('title')?.trim() ?? '')
}

/** Reads any CSS colour (oklch, a variable's value, a name) as sRGB, by painting one pixel with it. */
export function colorReader(): (css: string) => Rgba {
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const paint = canvas.getContext('2d', { willReadFrequently: true })!
  const known = new Map<string, Rgba>()
  return (css) => {
    let color = known.get(css)
    if (!color) {
      paint.clearRect(0, 0, 1, 1)
      paint.fillStyle = '#000'
      paint.fillStyle = css
      paint.fillRect(0, 0, 1, 1)
      const [r = 0, g = 0, b = 0, a = 0] = paint.getImageData(0, 0, 1, 1).data
      color = { r, g, b, a: a / 255 }
      known.set(css, color)
    }
    return color
  }
}
