'use client'

// What the Styles panel edits: the screen size (picked in the top bar, where it also sizes the
// canvas, as in Webflow: see screens.ts), the state select, and the legend for the label colours.
// Other screen sizes where the block already has styles are one click away. Edits for "All
// screens" reach every size; a control whose value a wider size overrides on the canvas says so
// and offers to edit that size (see OverrideMark).

import { Fragment, useMemo } from 'react'

import { STATES, variantPrefix, variantsInUse, type StyleState, type StyleTokens, type Variant } from '../../../core'
import { chooseScreen, choiceForBreakpoint } from '../screens'
import { useRuntime } from '../runtime'
import { Select, type SelectOption } from '../ui/Select'
import { useStyles } from './context'
import { STATE_LABELS } from './labels'
import { BREAKPOINT_NAMES, breakpointRange, BREAKPOINTS, breakpointWidths } from './tokens'

function safeVariantsInUse(className: string, tokens: StyleTokens): Variant[] {
  try {
    return variantsInUse(className, tokens)
  } catch {
    return []
  }
}

export function VariantBar() {
  const runtime = useRuntime()
  const { store } = runtime
  const { className, variant, tokens, editingClass, part } = useStyles()
  const widths = useMemo(() => breakpointWidths(tokens), [tokens])
  const inUse = useMemo(() => safeVariantsInUse(className, tokens), [className, tokens])
  const prefix = variantPrefix(variant)
  const name = BREAKPOINT_NAMES[variant.breakpoint]
  // Wider screen sizes where this block already has styles: one click shows and edits them.
  const otherSizes = BREAKPOINTS.filter((bp) => bp !== 'base' && bp !== variant.breakpoint && inUse.some((v) => v.breakpoint === bp))
  // A dot marks a state that already has styles at this screen size.
  const stateOptions = useMemo<SelectOption[]>(
    () =>
      STATES.map((id) => {
        const used = id !== 'default' && inUse.some((v) => v.breakpoint === variant.breakpoint && v.state === id)
        return { value: id, label: STATE_LABELS[id], suffix: used ? <span className="builder-styles__dot" aria-label="has styles" /> : undefined }
      }),
    [inUse, variant.breakpoint],
  )

  return (
    <div className="builder-styles__variants">
      <div className="builder-styles__state-row">
        <p className="builder-styles__variant-hint">
          {/* Always says what the controls change: the block (or part), or an editable class. */}
          Editing{' '}
          {editingClass ? (
            <code className="builder-styles__variant-class">.{editingClass.name}</code>
          ) : (
            <strong>{part ? 'this part' : 'this block'}</strong>
          )}{' '}
          for <strong data-tooltip="Pick the screen size in the top bar">{name}</strong>
          {variant.breakpoint !== 'base' && <>, {breakpointRange(widths, variant.breakpoint)}</>}
          {/* The Tailwind prefix, for developers. */}
          {prefix && (
            <>
              {' '}
              <code data-tooltip="The class prefix for this screen size and state">{prefix}</code>
            </>
          )}
        </p>
        <div className="builder-styles__state-field">
          <span aria-hidden="true">State</span>
          <Select
            size="compact"
            aria-label="State"
            options={stateOptions}
            value={variant.state}
            onValueChange={(state) => state && store.setVariant({ ...variant, state: state as StyleState })}
          />
        </div>
      </div>
      {otherSizes.length > 0 && (
        <p className="builder-styles__other-sizes">
          Also styled for{' '}
          {otherSizes.map((bp, i) => (
            <Fragment key={bp}>
              {i > 0 && ', '}
              <button type="button" className="builder-styles__size-link" onClick={() => chooseScreen(store, variant, widths, choiceForBreakpoint(bp))}>
                {BREAKPOINT_NAMES[bp]}
              </button>
            </Fragment>
          ))}
        </p>
      )}
    </div>
  )
}

/** One line under the screen sizes: what the label colours and the dot after a label mean. */
export function StyleLegend() {
  return (
    <p className="builder-styles__legend">
      <span className="builder-styles__legend-title">Labels:</span>
      <span className="builder-styles__legend-item" data-source="set" data-tooltip="A blue label has a value set for the screen size and state you are editing.">
        Set here
      </span>
      <span
        className="builder-styles__legend-item"
        data-source="inherited"
        data-tooltip="An amber label has a value inherited from a smaller screen size, the default state or an “All” field."
      >
        Inherited
      </span>
      <span
        className="builder-styles__legend-item"
        data-kind="override"
        data-tooltip="A dot after a label: a wider screen size sets its own value, and the canvas shows that one. Click the dot to edit or remove it."
      >
        Changed at a wider size
      </span>
    </p>
  )
}
