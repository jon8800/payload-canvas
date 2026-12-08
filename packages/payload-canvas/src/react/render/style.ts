// A block's CSS variables (`attributes.style`) and a component's own style, as one style object.
// Client-safe: no imports at run time.

import type { CSSProperties } from 'react'

/**
 * The block's CSS variables (`attributes.style`, from `attrs.style` and `$attrs.style.--<name>`
 * bindings) with the component's own style. A component that sets `style` on the element it
 * spreads `attributes` on passes both through this, or the variables are lost. Undefined when
 * both are empty.
 */
export function mergeStyle(variables: Record<string, string> | undefined, own?: CSSProperties): CSSProperties | undefined {
  if (!variables || Object.keys(variables).length === 0) return own
  return { ...(variables as CSSProperties), ...own }
}
