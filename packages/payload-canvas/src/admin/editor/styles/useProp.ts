'use client'

import { BREAKPOINTS, type StylePropertyDef, type StyleValue } from '../../../core'
import { useStyles } from './context'
import { propertyDef } from './model'

export type PropState = {
  def: StylePropertyDef | undefined
  value: StyleValue | null
  /** True when a class sets this property at exactly this variant. */
  isSet: boolean
  /** The selected blocks have different values. A new value goes to all of them. */
  mixed: boolean
  /**
   * The value the canvas shows instead, from a larger breakpoint than the one being edited
   * (`md:text-6xl` while editing base). Null when the edited value is what the canvas shows.
   */
  override: StyleValue | null
  set: (value: string | null, options?: { negative?: boolean }) => void
}

export function useProp(prop: string): PropState {
  const { read, canvasRead, variant, set } = useStyles()
  const value = read.get(prop)
  const shown = canvasRead?.get(prop) ?? null
  const override = shown && BREAKPOINTS.indexOf(shown.variant.breakpoint) > BREAKPOINTS.indexOf(variant.breakpoint) ? shown : null
  return {
    def: propertyDef(prop),
    value,
    isSet: value?.source === 'set',
    mixed: read.mixed?.(prop) ?? false,
    override,
    set: (v, options) => set(prop, v, options),
  }
}
