// The plan the motion runtime plays: start values, timing, keyframes, progress and the attributes
// it reads. Pure. Apart from motion.ts (shape, checks, labels, schemas), so a page with animations
// loads only this. motion.ts exports everything here again.

import type { EnterMotion, HoverMotion, PressMotion, ScrollMotion, LoopMotion, ProgressMotion, BlockMotion, MotionEasing, EnterTrigger, ProgressRange, ProgressCurve } from './motion'

/** The custom property a progress value goes to when the block names none. */
export const DEFAULT_PROGRESS_NAME = '--scroll-progress'

export const ENTER_DEFAULTS = {
  duration: 600,
  delay: 0,
  easing: 'ease-out' as MotionEasing,
  distance: 24,
  trigger: 'view' as EnterTrigger,
  amount: 0.2,
  offset: 0,
  repeat: false,
}
/** The gap between children when someone turns stagger on. */
export const DEFAULT_STAGGER = 80
export const HOVER_DEFAULTS = { distance: 4, scale: 1.03, angle: 6 }
export const PRESS_DEFAULTS = { scale: 0.97 }
export const SCROLL_DEFAULTS = { distance: 60, scale: 0.9 }
/** "recede": the brightness a block dims to while the next block covers it. */
export const RECEDE_BRIGHTNESS = 0.7
export const LOOP_DEFAULTS = { float: { duration: 3000, distance: 8 }, pulse: { duration: 1500, scale: 1.04 } }

// ---------------------------------------------------------------------------
// The plan the runtime plays (pure, so it is tested here)
// ---------------------------------------------------------------------------

/** Start values of an entrance. The end is the element's own style. */
export type EnterFrom = { opacity?: number; transform?: string; filter?: string; clipPath?: string }

/**
 * Where an entrance starts. With reduced motion every preset becomes a plain fade: no movement,
 * no blur, no wipe.
 */
export function enterFrom(enter: EnterMotion, reduced = false): EnterFrom {
  if (reduced) return { opacity: 0 }
  const d = enter.distance ?? ENTER_DEFAULTS.distance
  switch (enter.preset) {
    case 'fade':
      return { opacity: 0 }
    case 'fade-up':
      return { opacity: 0, transform: `translateY(${d}px)` }
    case 'fade-down':
      return { opacity: 0, transform: `translateY(${-d}px)` }
    case 'fade-left':
      return { opacity: 0, transform: `translateX(${d}px)` }
    case 'fade-right':
      return { opacity: 0, transform: `translateX(${-d}px)` }
    case 'zoom-in':
      return { opacity: 0, transform: 'scale(0.92)' }
    case 'zoom-out':
      return { opacity: 0, transform: 'scale(1.08)' }
    case 'blur-in':
      return { opacity: 0, filter: 'blur(10px)' }
    case 'wipe-up':
      return { clipPath: 'inset(100% 0% 0% 0%)' }
    case 'wipe-down':
      return { clipPath: 'inset(0% 0% 100% 0%)' }
    case 'wipe-left':
      return { clipPath: 'inset(0% 0% 0% 100%)' }
    case 'wipe-right':
      return { clipPath: 'inset(0% 100% 0% 0%)' }
  }
}

export type EnterTiming = {
  /** Milliseconds. */
  duration: number
  delay: number
  easing: MotionEasing
  /** Milliseconds between children, or 0. */
  stagger: number
}

/** Timing of an entrance. Reduced motion: at most 300 ms, eased, no spring bounce. */
export function enterTiming(enter: EnterMotion, reduced = false): EnterTiming {
  const duration = enter.duration ?? ENTER_DEFAULTS.duration
  const easing = enter.easing ?? ENTER_DEFAULTS.easing
  const stagger = enter.stagger ?? 0
  if (reduced) return { duration: Math.min(duration, 300), delay: enter.delay ?? 0, easing: 'ease-out', stagger: Math.min(stagger, 40) }
  return { duration, delay: enter.delay ?? 0, easing, stagger }
}

/** The "in view" settings of an entrance. */
export function enterView(enter: EnterMotion): { amount: number; offset: number; repeat: boolean; load: boolean } {
  return {
    amount: enter.amount ?? ENTER_DEFAULTS.amount,
    offset: enter.offset ?? ENTER_DEFAULTS.offset,
    repeat: enter.repeat === true,
    load: enter.trigger === 'load',
  }
}

/** A cubic-bezier curve for each eased easing (springs have none). */
export const EASING_CURVES: Record<'ease-out' | 'ease-in-out', [number, number, number, number]> = {
  'ease-out': [0.23, 1, 0.32, 1],
  'ease-in-out': [0.77, 0, 0.175, 1],
}

/** Spring bounce of the spring easings. */
export const SPRING_BOUNCE: Record<'spring' | 'bouncy', number> = { spring: 0, bouncy: 0.25 }

/** The transform a hover or press effect adds. `tilt` is [x, y] from -1 to 1 (pointer from the center). */
export function interactTransform(
  hover: HoverMotion | undefined,
  press: PressMotion | undefined,
  state: { hovered: boolean; pressed: boolean; tilt?: [number, number] },
): string {
  const parts: string[] = []
  if (hover && state.hovered) {
    if (hover.preset === 'lift') parts.push(`translateY(${-(hover.distance ?? HOVER_DEFAULTS.distance)}px)`)
    if (hover.preset === 'grow') parts.push(`scale(${hover.scale ?? HOVER_DEFAULTS.scale})`)
    if (hover.preset === 'tilt') {
      const angle = hover.angle ?? HOVER_DEFAULTS.angle
      const [x, y] = state.tilt ?? [0, 0]
      parts.push(`perspective(800px) rotateX(${round(-y * angle)}deg) rotateY(${round(x * angle)}deg)`)
    }
  }
  if (press && state.pressed) parts.push(`scale(${press.scale ?? PRESS_DEFAULTS.scale})`)
  return parts.length > 0 ? parts.join(' ') : 'none'
}

const round = (n: number) => Math.round(n * 100) / 100

/** The properties a scroll effect animates. They add to the block's own transform and to the other effects. */
export type ScrollProperty = 'translate' | 'opacity' | 'scale' | 'filter'

/**
 * A scroll-linked effect: keyframes of CSS properties over a pass through the window.
 * `offset` pairs are [element progress, window progress] (Motion's `scroll` offsets): [0, 1] is the
 * element's top at the window's bottom, [1, 0] its bottom at the window's top. `target` names the
 * element whose pass drives it: the block itself, or the block's next sibling (the card that slides
 * over a receding card). Every offset here maps to a native ViewTimeline range, so the browser
 * runs the effect off the main thread where it can.
 */
export type ScrollPlan = {
  keyframes: Partial<Record<ScrollProperty, Array<string | number>>>
  offset: [[number, number], [number, number]]
  target: 'self' | 'next'
}

/** The plan of a scroll effect. Null with reduced motion for effects that move or scale. */
export function scrollPlan(scroll: ScrollMotion, reduced = false): ScrollPlan | null {
  // Fade and zoom finish when the block's middle reaches the window's bottom edge.
  if (scroll.preset === 'fade') return { keyframes: { opacity: [0, 1] }, offset: [[0, 1], [0.5, 1]], target: 'self' }
  if (reduced) return null
  if (scroll.preset === 'zoom') return { keyframes: { scale: [scroll.scale ?? SCROLL_DEFAULTS.scale, 1] }, offset: [[0, 1], [0.5, 1]], target: 'self' }
  if (scroll.preset === 'recede') {
    // Follows the next block from the window's bottom to its top. The next block's own pass is
    // never affected by `position: sticky` on this block, and it ends when the next card reaches
    // the top, where a stacked card sticks and covers this one. The last block has no next one.
    return {
      keyframes: { scale: [1, scroll.scale ?? SCROLL_DEFAULTS.scale], filter: ['brightness(1)', `brightness(${RECEDE_BRIGHTNESS})`] },
      offset: [[0, 1], [0, 0]],
      target: 'next',
    }
  }
  const d = scroll.distance ?? SCROLL_DEFAULTS.distance
  return { keyframes: { translate: [`0px ${d}px`, `0px ${-d}px`] }, offset: [[0, 1], [1, 0]], target: 'self' }
}

/** A loop: one CSS property, there and back forever. Null with reduced motion. */
export function loopPlan(loop: LoopMotion, reduced = false): { property: 'translate' | 'scale'; keyframes: Array<string | number>; duration: number } | null {
  if (reduced) return null
  const defaults = LOOP_DEFAULTS[loop.preset]
  const duration = loop.duration ?? defaults.duration
  if (loop.preset === 'pulse') return { property: 'scale', keyframes: [1, loop.scale ?? LOOP_DEFAULTS.pulse.scale], duration }
  const d = loop.distance ?? LOOP_DEFAULTS.float.distance
  return { property: 'translate', keyframes: ['0px 0px', `0px ${-d}px`], duration }
}

/** The block's place for a progress value: its top relative to the window's top, and its height. */
export type ProgressBox = { top: number; height: number }

/**
 * The block tops (relative to the window's top) where a range starts and ends. The top goes down
 * as the page scrolls, so `from` is the larger one. "contain" on a block shorter than the window
 * runs while all of it is in view.
 */
export function progressBounds(range: ProgressRange, box: ProgressBox, viewport: number): { from: number; to: number } {
  const { height } = box
  if (range === 'cover') return { from: viewport, to: -height }
  if (range === 'enter') return { from: viewport, to: viewport - height }
  if (range === 'exit') return { from: 0, to: -height }
  return { from: Math.max(0, viewport - height), to: Math.min(0, viewport - height) }
}

const CURVES: Record<ProgressCurve, (t: number) => number> = {
  linear: (t) => t,
  'ease-in': (t) => t * t * t,
  'ease-out': (t) => 1 - (1 - t) ** 3,
  'ease-in-out': (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
}

/**
 * The progress value (0 to 1) of a block at its place `box` in a window `viewport` pixels tall.
 * Before the range: 0. After it: 1. `start` and `end` move the range by pixels of scroll.
 */
export function progressAt(progress: ProgressMotion, box: ProgressBox, viewport: number): number {
  const bounds = progressBounds(progress.preset, box, viewport)
  const from = bounds.from - (progress.start ?? 0)
  const to = bounds.to - (progress.end ?? 0)
  const span = from - to
  const linear = span <= 0 ? (box.top <= from ? 1 : 0) : Math.min(1, Math.max(0, (from - box.top) / span))
  return CURVES[progress.curve ?? 'linear'](linear)
}

// ---------------------------------------------------------------------------
// Rendering attributes (RenderLayout and custom renderers)
// ---------------------------------------------------------------------------

/** The block's motion settings as JSON. The runtime reads it. */
export const MOTION_ATTR = 'data-motion'
/** A direct child of a block whose entrance has `stagger`: it plays the parent's entrance. */
export const MOTION_ITEM_ATTR = 'data-motion-item'
/** Starts hidden (only while JavaScript runs) until the runtime takes it over. */
export const MOTION_REVEAL_ATTR = 'data-motion-reveal'
/** Set by the runtime once it controls the element. */
export const MOTION_READY_ATTR = 'data-motion-ready'

/** True when the entrance plays on the block's children instead of the block. */
export function staggersChildren(motion: BlockMotion | undefined): boolean {
  return Boolean(motion?.enter && (motion.enter.stagger ?? 0) > 0)
}
