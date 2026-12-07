// Block animations in the canvas. The canvas never animates on its own: blocks show their final
// state. The editor's "Play animations" toggle (`motionPlay`) runs the runtime as on the site, and
// its Preview (`motionPreview`) plays one block once.

import { DEFAULT_PROGRESS_NAME, MOTION_ATTR, parseMotionAttribute, type BlockMotion } from '../../core'

import { previewMotion, startMotion } from '../motion/runtime'

/** How long a preview waits for its block to render with the new settings. */
const PREVIEW_WAIT_MS = 1000
const RETRY_MS = 80

export type CanvasMotion = {
  play: (on: boolean) => void
  preview: (id: string) => void
  /** Writes a scroll progress value (0 to 1) on the block, or removes it (`null`). */
  scrub: (id: string, progress: number | null) => void
  dispose: () => void
}

/** The custom property a block's progress goes to: its own name, else the default. */
export function progressNameOf(el: Element): string {
  return parseMotionAttribute(el.getAttribute(MOTION_ATTR))?.progress?.name ?? DEFAULT_PROGRESS_NAME
}

/**
 * `motionOf` gives a block's motion in the newest layout from the admin. A preview waits until
 * the block renders with exactly those settings (the edit that asked for it may not be on screen
 * yet), for up to a second. `onSettled` runs when a preview ends, when playing stops and, while
 * playing, when an entrance, hover or press ends: blocks are
 * back in place, so the editor measures them again (a transform does not resize anything, so no
 * observer notices it).
 */
export function createCanvasMotion(motionOf: (id: string) => BlockMotion | undefined, onSettled: () => void = () => {}): CanvasMotion {
  let stop: (() => void) | null = null
  let frame = 0
  let timer = 0
  /** The block scrubbed now, and the property it got. */
  let scrubbed: { el: HTMLElement; name: string } | null = null

  const cancelPreview = () => {
    cancelAnimationFrame(frame)
    window.clearTimeout(timer)
  }

  return {
    play(on) {
      // Each entrance, hover and press that ends leaves its block in a new place: measure again.
      if (on && !stop) stop = startMotion({ onSettle: onSettled })
      if (!on && stop) {
        stop()
        stop = null
        requestAnimationFrame(onSettled)
      }
    },
    preview(id) {
      cancelPreview()
      const until = Date.now() + PREVIEW_WAIT_MS
      const attempt = () => {
        const el = document.querySelector(`[data-block-id="${CSS.escape(id)}"]`)
        const motion = motionOf(id)
        const current = el?.getAttribute(MOTION_ATTR) ?? null
        const ready = el !== null && motion !== undefined && current === JSON.stringify(motion)
        if (el && (ready || (Date.now() >= until && current))) {
          void previewMotion(el).finally(() => requestAnimationFrame(onSettled))
          return
        }
        if (Date.now() < until) timer = window.setTimeout(attempt, RETRY_MS)
      }
      // Two frames: React commits the layout that came just before this message.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(attempt)
      })
    },
    scrub(id, progress) {
      const el = document.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`)
      if (scrubbed && (progress === null || scrubbed.el !== el)) {
        scrubbed.el.style.removeProperty(scrubbed.name)
        scrubbed = null
        // While animations play, the scroll owns the value again.
        if (stop) window.dispatchEvent(new Event('scroll'))
      }
      if (!el || progress === null) return
      const name = progressNameOf(el)
      el.style.setProperty(name, Math.min(1, Math.max(0, progress)).toFixed(4))
      scrubbed = { el, name }
      requestAnimationFrame(onSettled)
    },
    dispose() {
      cancelPreview()
      scrubbed?.el.style.removeProperty(scrubbed.name)
      scrubbed = null
      stop?.()
      stop = null
    },
  }
}
