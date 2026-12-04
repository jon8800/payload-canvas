'use client'

// The screen size buttons and the state select, and the legend for the label colours under them.
// Dots mark screen sizes and states that already have styles. The screen size here is independent
// of the canvas width. Edits for "All screens" reach every size; a control whose value a wider
// size overrides on the canvas says so and offers to edit that size (see OverrideMark). When the
// canvas is too narrow for the chosen size, a hint offers to resize it.

import { useMemo } from 'react'

import { STATES, variantPrefix, variantsInUse, type Breakpoint, type StyleState, type StyleTokens, type Variant } from '../../../core'
import { Icon, type IconName } from '../icons'
import { useRuntime } from '../runtime'
import { Select, type SelectOption } from '../ui/Select'
import { useValue } from '../valueStore'
import { useStyles } from './context'
import { breakpointTooltip, STATE_LABELS } from './labels'
import { BREAKPOINT_NAMES, breakpointRange, BREAKPOINTS, breakpointWidths } from './tokens'

/** One device icon per screen size: the buttons stay one compact row; the name is in the tooltip and the line below. */
const BREAKPOINT_ICONS: Record<Breakpoint, IconName> = {
  base: 'screensAll',
  sm: 'phoneWide',
  md: 'tablet',
  lg: 'laptop',
  xl: 'desktop',
  '2xl': 'monitorWide',
}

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
  const frame = useValue(runtime.frame)
  const widths = useMemo(() => breakpointWidths(tokens), [tokens])
  const inUse = useMemo(() => safeVariantsInUse(className, tokens), [className, tokens])
  const prefix = variantPrefix(variant)
  const minWidth = widths[variant.breakpoint]
  const name = BREAKPOINT_NAMES[variant.breakpoint]
  const tooNarrow = variant.breakpoint !== 'base' && frame.width > 0 && frame.width < minWidth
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
      <fieldset className="builder-styles__breakpoints" aria-label="Screen size">
        {BREAKPOINTS.map((bp) => {
          const used = inUse.some((v) => v.breakpoint === bp)
          return (
            <button
              key={bp}
              type="button"
              className="builder-styles__chip"
              aria-pressed={variant.breakpoint === bp}
              aria-label={`${BREAKPOINT_NAMES[bp]}, ${breakpointRange(widths, bp)}${used ? ', has styles' : ''}`}
              data-tooltip={breakpointTooltip(bp, widths)}
              onClick={() => store.setVariant({ ...variant, breakpoint: bp })}
            >
              <Icon name={BREAKPOINT_ICONS[bp]} size={16} />
              {used && <span className="builder-styles__dot" />}
            </button>
          )
        })}
      </fieldset>
      <div className="builder-styles__state-row">
        <p className="builder-styles__variant-hint">
          {/* Always says what the controls change: the block (or part), or an editable class. */}
          Editing{' '}
          {editingClass ? (
            <code className="builder-styles__variant-class">.{editingClass.name}</code>
          ) : (
            <strong>{part ? 'this part' : 'this block'}</strong>
          )}{' '}
          for <strong>{name}</strong>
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
      {tooNarrow && (
        <output className="builder-styles__width-hint">
          <span>
            {name} styles do not show at the canvas width of {Math.round(frame.width)} px.
          </span>
          <button type="button" className="builder-styles__width-action" onClick={() => store.setCanvasWidth(minWidth)}>
            <Icon name="width" size={14} /> Resize canvas
          </button>
        </output>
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
