// Read by the sticky runway component. A leaf module: no block definitions. The block definition
// re-exports these values.

/** The runway lengths the inspector offers, in window heights. A class (`h-[340vh]`) sets any other. */
export const RUNWAY_LENGTHS = ['150vh', '200vh', '250vh', '300vh', '400vh', '500vh'] as const

/** A CSS length the runway accepts for its sticky top: `0`, or a number with px, rem, em, vh, svh, dvh or %. */
export const RUNWAY_TOP = /^(0|\d+(\.\d+)?(px|rem|em|vh|svh|dvh|%))$/

/**
 * The runway's own look. `:where()` gives every rule no specificity, so a class on the block (a
 * height) or on its `children` part (a top, a height) wins. Reduced motion: nothing is pinned.
 */
export const RUNWAY_CSS = [
  ':where([data-runway]){position:relative;height:var(--runway-length,200vh)}',
  ':where([data-runway-pin]){position:sticky;top:var(--runway-top,0px);height:calc(100vh - var(--runway-top,0px));height:calc(100svh - var(--runway-top,0px));overflow:clip}',
  '@media (prefers-reduced-motion:reduce){:where([data-runway]){height:auto}:where([data-runway-pin]){position:relative;height:auto;min-height:calc(100svh - var(--runway-top,0px))}}',
].join('\n')
