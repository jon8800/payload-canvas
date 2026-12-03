// "Pin while the parent scrolls": `position: sticky`, a top offset and `align-self: start`, as
// classes at one variant, so a site can pin a block on wide screens only (`lg:sticky`).
import { getStyleValue, setStyleValue } from './edit'
import type { StyleTokenHints, StyleValue, Variant } from './types'

export type PinState = {
  /** The block sticks at this variant: `sticky` set here or at a smaller breakpoint. */
  pinned: boolean
  /** `sticky` is set at exactly this variant. */
  set: boolean
  /** The top offset at this variant, or null. */
  top: StyleValue | null
}

/** The pin at one variant. */
export function pinAt(className: string, variant: Variant, tokens: StyleTokenHints = {}): PinState {
  const position = getStyleValue(className, 'position', variant, tokens)
  const pinned = position?.value === 'sticky'
  return { pinned, set: pinned && position?.source === 'set', top: getStyleValue(className, 'top', variant, tokens) }
}

/**
 * Pins the block at one variant (`sticky`, `top-…`, `self-start`), or with `null` unpins it there.
 * Unpinning removes the three classes at the variant. When the block is still pinned from a
 * smaller breakpoint, it writes `static` and `self-auto` at the variant, so the pin ends there.
 * `top` is a model value: a spacing step ("24") or an arbitrary value ("[5rem]"); see `pinTopValue`.
 */
export function setPin(className: string, variant: Variant, pin: { top: string } | null, tokens: StyleTokenHints = {}): string {
  if (pin) {
    const sticky = setStyleValue(className, 'position', variant, 'sticky', { tokens })
    const top = setStyleValue(sticky, 'top', variant, pin.top, { tokens })
    return setStyleValue(top, 'align-self', variant, 'start', { tokens })
  }
  let next = className
  for (const property of ['position', 'top', 'align-self']) next = setStyleValue(next, property, variant, null, { tokens })
  if (getStyleValue(next, 'position', variant, tokens)?.value !== 'sticky') return next
  next = setStyleValue(next, 'position', variant, 'static', { tokens })
  if (getStyleValue(next, 'align-self', variant, tokens)?.value === 'start') next = setStyleValue(next, 'align-self', variant, 'auto', { tokens })
  return next
}

/**
 * The model value for a typed top offset. Empty is "0". A number is a spacing step ("24":
 * `top-24`). A variable name is read with `var()` ("--bar-h": `top-[var(--bar-h)]`). Any other
 * CSS length or expression is an arbitrary value ("5rem", "calc(var(--bar-h) + 5vh)").
 */
export function pinTopValue(text: string): string {
  const value = text.trim()
  if (!value) return '0'
  if (/^\d+(\.\d+)?$/.test(value) || value === 'px' || (value.startsWith('[') && value.endsWith(']'))) return value
  const css = value.startsWith('--') ? `var(${value})` : value
  return `[${css.replace(/\s+/g, '_')}]`
}
