// Class edits the fixes make, through the Styles panel's class model. Pure.

import { BREAKPOINTS, getStyleValue, setStyleValue, type Breakpoint, type StyleTokens } from '../../../core'
import type { OverflowFix } from './measure'

/** Sets a property where its value at `breakpoint` comes from, so the new value shows there. */
export function setWhereItApplies(className: string, property: string, value: string, breakpoint: Breakpoint, tokens: StyleTokens): string {
  const current = getStyleValue(className, property, { breakpoint, state: 'default' }, tokens)
  return setStyleValue(className, property, current?.variant ?? { breakpoint: 'base', state: 'default' }, value, { tokens })
}

/**
 * Sets a property for phones only: the base classes get `value`, and the value the block had moves
 * to the first breakpoint above phones (`md`), unless a class sets it there already.
 */
export function setOnPhones(className: string, property: string, value: string, tokens: StyleTokens, otherwise?: string): string {
  const base = getStyleValue(className, property, { breakpoint: 'base', state: 'default' }, tokens)
  const larger = BREAKPOINTS.slice(1, BREAKPOINTS.indexOf('md') + 1).some((breakpoint) => {
    const own = getStyleValue(className, property, { breakpoint, state: 'default' }, tokens)
    return own !== null && own.variant.breakpoint !== 'base'
  })
  const next = setStyleValue(className, property, { breakpoint: 'base', state: 'default' }, value, { tokens })
  const before = base?.value ?? otherwise
  if (larger || !before) return next
  return setStyleValue(next, property, { breakpoint: 'md', state: 'default' }, before, { tokens, negative: base?.negative })
}

/** The classes for a fix that worked on the copy (measure.ts, `TRIES`). */
export function overflowClasses(className: string, fix: OverflowFix, tokens: StyleTokens): string {
  switch (fix) {
    case 'columns':
      return setOnPhones(className, 'grid-cols', '1', tokens)
    case 'wrap':
      return setOnPhones(className, 'flex-wrap', 'wrap', tokens, 'nowrap')
    case 'scroll':
      return setWhereItApplies(setWhereItApplies(className, 'overflow-x', 'auto', 'base', tokens), 'max-width', 'full', 'base', tokens)
    case 'words':
      return `${setWhereItApplies(className, 'min-width', '0', 'base', tokens)} wrap-anywhere`.trim()
    default:
      return setWhereItApplies(setWhereItApplies(className, 'max-width', 'full', 'base', tokens), 'min-width', '0', 'base', tokens)
  }
}
