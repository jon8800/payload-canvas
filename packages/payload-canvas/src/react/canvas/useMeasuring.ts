// Tells the editor where every block is: after a render, a resize and a scroll, at most once per frame.

import { useCallback, useEffect, useRef, type RefObject } from 'react'

import type { CanvasMeasurement } from '../../core'
import { measure, sameMeasurement, scrollsWithPage } from './measure'
import { send } from './send'

/** This long after the last scroll event, the canvas measures everything again. */
const SCROLL_END_MS = 120
/** After an edit that changes content only, measure once typing pauses for this long. */
const CONTENT_SETTLE_MS = 200

/**
 * The elements whose size changes the canvas measures again: every block and slot element. A box
 * with `display: contents` (a live saved section, a repeat without a tag) has no size of its own,
 * and ResizeObserver never reports it, so its children count instead.
 */
export function observedElements(root: ParentNode): Element[] {
  const out: Element[] = []
  for (const el of root.querySelectorAll<HTMLElement>('[data-block-id], [data-slot-owner]')) {
    if (el.style.display === 'contents') out.push(...el.children)
    else out.push(el)
  }
  return out
}

export function useMeasuring(rootRef: RefObject<HTMLDivElement | null>) {
  const frameRequest = useRef(0)
  const observer = useRef<ResizeObserver | null>(null)
  /** What `observer` watches, so a render only adds and removes the difference. */
  const observed = useRef(new Set<Element>())

  // Coalesce every trigger (render, resize, scroll) into one measurement per frame. An unchanged
  // measurement is not sent: the admin would redraw the overlay for nothing.
  const lastMeasure = useRef<CanvasMeasurement | null>(null)
  const scheduleMeasure = useCallback(() => {
    if (frameRequest.current) return
    frameRequest.current = requestAnimationFrame(() => {
      frameRequest.current = 0
      if (!rootRef.current) return
      const measurement = measure(rootRef.current)
      if (sameMeasurement(lastMeasure.current, measurement)) return
      lastMeasure.current = measurement
      send({ type: 'measure', measurement })
    })
  }, [rootRef])
  // A scroll of the page moves every rect by the same distance, so the editor only gets the new
  // scroll position: measuring hundreds of blocks per frame made scrolling a large page stutter.
  // A full measurement follows when the scroll ends.
  const scrollFrame = useRef(0)
  const scrollEnd = useRef(0)
  const contentSettle = useRef(0)
  const followScroll = useCallback(
    (page: boolean) => {
      const last = lastMeasure.current
      if (!page || !last || !scrollsWithPage(last)) {
        scheduleMeasure()
        return
      }
      window.clearTimeout(scrollEnd.current)
      scrollEnd.current = window.setTimeout(scheduleMeasure, SCROLL_END_MS)
      if (scrollFrame.current) return
      scrollFrame.current = requestAnimationFrame(() => {
        scrollFrame.current = 0
        // A measurement planned for this frame has the new positions already.
        if (!frameRequest.current) send({ type: 'scrolled', scroll: { x: window.scrollX, y: window.scrollY } })
      })
    },
    [scheduleMeasure],
  )

  // Observes the current block and slot elements and measures.
  const observeBlocks = useCallback((contentOnly = false) => {
    const ro = observer.current
    const root = rootRef.current
    if (!ro || !root) return
    // Only the difference: a newly observed element always reports once, so observing every block
    // again made each edit measure the whole page twice.
    const next = new Set<Element>([root, ...observedElements(root)])
    for (const el of observed.current) if (!next.has(el)) ro.unobserve(el)
    for (const el of next) if (!observed.current.has(el)) ro.observe(el)
    observed.current = next
    window.clearTimeout(contentSettle.current)
    // Typing: every key would measure every block, and the text rarely moves one. A block that
    // grows is measured at once anyway (the ResizeObserver).
    if (contentOnly) contentSettle.current = window.setTimeout(scheduleMeasure, CONTENT_SETTLE_MS)
    else scheduleMeasure()
  }, [rootRef, scheduleMeasure])

  /** Watches the blocks in an element that just opened (a popup, a `<details>`), and measures. */
  const observeInside = useCallback((element: Element) => {
    const ro = observer.current
    if (ro) for (const el of element.querySelectorAll('[data-block-id], [data-slot-owner]')) {
      ro.observe(el)
      observed.current.add(el)
    }
    scheduleMeasure()
  }, [scheduleMeasure])

  useEffect(() => {
    if (window.parent === window) return
    observer.current = new ResizeObserver(scheduleMeasure)
    observed.current = new Set()
    return () => {
      observer.current?.disconnect()
      observer.current = null
      cancelAnimationFrame(frameRequest.current)
      cancelAnimationFrame(scrollFrame.current)
      frameRequest.current = 0
      scrollFrame.current = 0
      window.clearTimeout(scrollEnd.current)
      window.clearTimeout(contentSettle.current)
    }
  }, [scheduleMeasure])

  return { scheduleMeasure, followScroll, observeBlocks, observeInside }
}
