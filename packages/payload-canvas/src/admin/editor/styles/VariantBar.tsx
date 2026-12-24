'use client'

// The top of the Styles panel, in one row: the screen size the controls edit (picked in the top
// bar, where it also sizes the canvas, as in Webflow: see screens.ts), the state select, and a "?"
// that explains the label colours. Other screen sizes where the block already has styles are one
// click away, on a second row only when there are any. Edits for "All screens" reach every size;
// a control whose value a wider size overrides on the canvas says so and offers to edit that size
// (see OverrideMark). What the controls edit (the block, a part, an editable class) shows above
// this bar: the Style target select and the class banner.

import { Fragment, useMemo } from 'react'

import { STATES, variantPrefix, variantsInUse, type StyleState, type StyleTokens, type Variant } from '../../../core'
import { Icon } from '../icons'
import { chooseScreen, choiceForBreakpoint, SCREEN_CHOICES } from '../screens'
import { useRuntime } from '../runtime'
import { Select, type SelectOption } from '../ui/Select'
import { useStyles } from './context'
import { STATE_LABELS } from './labels'
import { startParentHover, StateOptions } from './StateOptions'
import { Popover, usePopover } from './popover'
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
  const { blockId, className, editingClass, variant, tokens } = useStyles()
  const widths = useMemo(() => breakpointWidths(tokens), [tokens])
  const inUse = useMemo(() => safeVariantsInUse(className, tokens), [className, tokens])
  const prefix = variantPrefix(variant)
  const name = BREAKPOINT_NAMES[variant.breakpoint]
  const range = variant.breakpoint === 'base' ? null : breakpointRange(widths, variant.breakpoint)
  // The same icon as the screen size in the top bar.
  const icon = SCREEN_CHOICES.find((choice) => choice.id === choiceForBreakpoint(variant.breakpoint))?.icon ?? 'screensAll'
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
        <p className="builder-styles__screen" data-tooltip={`Your changes apply to ${range ? `${name}, ${range}` : 'every screen size'}. Pick the screen size in the top bar.${prefix ? ` Class prefix: ${prefix}` : ''}`}>
          <Icon name={icon} size={14} />
          <span className="builder-styles__visually-hidden">Styles for </span>
          <strong>{name}</strong>
          {range && <span className="builder-styles__screen-range">{range}</span>}
          {/* The Tailwind prefix, for developers. The state select says the state already. */}
          {prefix && variant.state === 'default' && <code>{prefix}</code>}
        </p>
        <div className="builder-styles__state-field">
          <span aria-hidden="true">State</span>
          <Select
            size="compact"
            aria-label="State"
            options={stateOptions}
            value={variant.state}
            onValueChange={(state) => {
              if (!state) return
              if (state === 'group-hover' && !editingClass) startParentHover(runtime, blockId)
              store.setVariant({ ...variant, state: state as StyleState })
            }}
          />
        </div>
        <LabelHelp />
      </div>
      <StateOptions />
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

/** The "?" at the end of the row: a popover with sample labels in each colour and what they mean. */
function LabelHelp() {
  const pop = usePopover('auto')
  return (
    <>
      <button
        type="button"
        className="builder-editor__icon-button builder-editor__icon-button--small"
        aria-label="What the label colours mean"
        aria-expanded={pop.open}
        data-tooltip="What the label colours mean"
        onClick={(e) => pop.toggle(e.currentTarget)}
      >
        <Icon name="help" size={14} />
      </button>
      <Popover {...pop.props} label="Label colours" className="builder-styles__popover--legend">
        <p className="builder-styles__legend-title">Label colours</p>
        <dl className="builder-styles__legend">
          <dt data-source="set">Width</dt>
          <dd>Set for this screen size and state.</dd>
          <dt data-source="inherited">Width</dt>
          <dd>Inherited from a smaller screen size, the default state or an “All” field.</dd>
          <dt data-source="none">Width</dt>
          <dd>Not set.</dd>
          <dt data-kind="override">Width</dt>
          <dd>A wider screen size sets its own value, and the canvas shows that one. Click the dot to edit or remove it.</dd>
        </dl>
      </Popover>
    </>
  )
}
