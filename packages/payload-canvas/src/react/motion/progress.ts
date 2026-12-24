// Scroll progress values (`block.motion.progress`): a number from 0 to 1 in a CSS custom property
// on the block, written while the page scrolls. No Motion, no React.
//
// Cost: one `requestAnimationFrame` loop for every progress block of the document, and only while
// the page scrolls or resizes. A frame reads one rect per block near the window (first all
// reads, then all writes, so the browser lays out once), and writes a value only when it changed.
// Blocks far from the window are not read: an IntersectionObserver turns them on and off.

import type { ProgressMotion } from '../../core/motion'
import { DEFAULT_PROGRESS_NAME, progressAt } from '../../core/motionPlan'

type ProgressEntry = {
  el: HTMLElement
  progress: ProgressMotion
  name: string
  /** The value written last, as text. */
  written: string
}

/** How far outside the window a block starts to be read: half a window above and below. */
const NEAR = '50% 0px 50% 0px'

export type ProgressLoop = {
  add: (el: HTMLElement, progress: ProgressMotion) => () => void
  /** Reads and writes every block near the window now (tests, and a block just added). */
  flush: () => void
  stop: () => void
  /** For tests: the blocks read in the next frame. */
  readonly active: ReadonlySet<ProgressEntry>
}

/**
 * The progress loop of one window. With `reduced`, every value is 1 (the readable end state) and
 * nothing listens to the scroll.
 */
export function createProgressLoop(win: Window, reduced: boolean): ProgressLoop {
  const entries = new Map<HTMLElement, ProgressEntry>()
  const active = new Set<ProgressEntry>()
  let frame = 0
  let listening = false

  const write = (entry: ProgressEntry, value: number) => {
    const text = value.toFixed(4)
    if (text === entry.written) return
    entry.written = text
    entry.el.style.setProperty(entry.name, text)
  }

  const measure = (list: Iterable<ProgressEntry>) => {
    const viewport = win.innerHeight
    // All reads first, then all writes: one layout per frame.
    const values: Array<[ProgressEntry, number]> = []
    for (const entry of list) {
      const rect = entry.el.getBoundingClientRect()
      values.push([entry, progressAt(entry.progress, { top: rect.top, height: rect.height }, viewport)])
    }
    for (const [entry, value] of values) write(entry, value)
  }

  const run = () => {
    frame = 0
    measure(active)
  }
  const queue = () => {
    if (!frame && active.size > 0) frame = win.requestAnimationFrame(run)
  }

  const IO = (win as Window & { IntersectionObserver?: typeof IntersectionObserver }).IntersectionObserver
  const observer =
    reduced || typeof IO !== 'function'
      ? null
      : new IO(
          (records: IntersectionObserverEntry[]) => {
            const left: ProgressEntry[] = []
            for (const record of records) {
              const entry = entries.get(record.target as HTMLElement)
              if (!entry) continue
              if (record.isIntersecting) active.add(entry)
              else if (active.delete(entry)) left.push(entry)
            }
            // A block that left gets its last value (0 above the range, 1 below it) once.
            if (left.length > 0) measure(left)
            queue()
          },
          { rootMargin: NEAR },
        )

  const listen = (on: boolean) => {
    if (on === listening) return
    listening = on
    const method = on ? 'addEventListener' : 'removeEventListener'
    win[method]('scroll', queue, { passive: true, capture: true } as AddEventListenerOptions)
    win[method]('resize', queue)
  }

  return {
    active,
    add(el, progress) {
      const entry: ProgressEntry = { el, progress, name: progress.name ?? DEFAULT_PROGRESS_NAME, written: '' }
      entries.set(el, entry)
      if (reduced) {
        write(entry, 1)
      } else {
        // The first value straight away, so the first paint is right.
        measure([entry])
        // Without an IntersectionObserver every block is read in every frame.
        if (observer) observer.observe(el)
        else active.add(entry)
        listen(true)
      }
      return () => {
        entries.delete(el)
        active.delete(entry)
        observer?.unobserve(el)
        el.style.removeProperty(entry.name)
        if (entries.size === 0) listen(false)
      }
    },
    flush() {
      measure(active)
    },
    stop() {
      if (frame) win.cancelAnimationFrame(frame)
      frame = 0
      observer?.disconnect()
      listen(false)
      for (const entry of entries.values()) entry.el.style.removeProperty(entry.name)
      entries.clear()
      active.clear()
    },
  }
}
