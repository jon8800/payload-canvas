'use client'

// Small controls shared by every section. Each one reads a property at the current variant
// and writes it through the editor store, so undo and redo work.

import { useId, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react'

import type { Breakpoint, StylePropertyDef, StyleTokens, StyleValue } from '../../../core'
import { Icon } from '../icons'
import { useRuntime } from '../runtime'
import { chooseScreen, choiceForBreakpoint } from '../screens'
import { Select } from '../ui/Select'
import { Slider } from '../ui/Slider'
import { ColorField } from './ColorPicker'
import { useStyles, writeStyle } from './context'
import { ChevronIcon, ResetIcon } from './icons'
import { fractionPercent, overrideHint, pixelText, PROP_HINTS, SIZE_HINTS, sourceHint, spacingPixels } from './labels'
import { displayValue, parseTyped } from './model'
import { filterSuggestions, Popover, SuggestList, usePopover, type Suggestion } from './popover'
import { BREAKPOINT_NAMES, breakpointWidths } from './tokens'
import { useProp } from './useProp'

/** "1.02": a decimal number that is not a listed scale value is arbitrary when it replaces one. */
const DECIMAL = /^\d*\.\d+$/

/**
 * Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y in a style control undo the editor, not the input: the value
 * is already applied, so the input has nothing of its own to undo.
 */
export function useUndoKeys(): (e: KeyboardEvent<HTMLElement>) => boolean {
  const { store } = useRuntime()
  return (e) => {
    const mod = e.ctrlKey || e.metaKey
    const key = e.key.toLowerCase()
    if (!mod || (key !== 'z' && key !== 'y')) return false
    e.preventDefault()
    e.stopPropagation()
    if (key === 'y' || e.shiftKey) store.redo()
    else store.undo()
    return true
  }
}

/** Switches to another screen size (same state), and sizes the canvas for it, as the top bar does. */
function useEditBreakpoint(): (breakpoint: Breakpoint) => void {
  const { store } = useRuntime()
  const { variant, tokens } = useStyles()
  const widths = useMemo(() => breakpointWidths(tokens), [tokens])
  return (breakpoint) => chooseScreen(store, variant, widths, choiceForBreakpoint(breakpoint))
}

/**
 * A small dot after a label: a larger breakpoint overrides this value on the canvas. Hover says
 * which class wins. A click opens a small popover to edit that breakpoint or remove the class.
 */
export function OverrideMark({ prop }: { prop: string }) {
  const runtime = useRuntime()
  const { blockId, part, tokens, error } = useStyles()
  const { def, override } = useProp(prop)
  const edit = useEditBreakpoint()
  const pop = usePopover('auto')
  if (!override) return null
  const breakpoint = override.variant.breakpoint
  const name = BREAKPOINT_NAMES[breakpoint]
  const hint = overrideHint(override)
  return (
    <>
      <button
        type="button"
        className="builder-styles__override-mark"
        data-tooltip={`${hint}\nClick to edit or remove it.`}
        data-tooltip-side="top"
        aria-label={hint}
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        onClick={(e) => pop.toggle(e.currentTarget)}
      />
      <Popover {...pop.props} label={`${def?.label ?? prop} override`} className="builder-styles__popover--override">
        <p className="builder-styles__override-text">
          {name} and up use <code>{override.className}</code>. The canvas is that wide, so it shows that value, not the one set here.
        </p>
        <div className="builder-styles__override-actions">
          <button
            type="button"
            className="builder-styles__button builder-styles__button--primary"
            onClick={() => {
              pop.hide()
              edit(breakpoint)
            }}
          >
            Edit for {name}
          </button>
          <button
            type="button"
            className="builder-styles__button"
            onClick={() => {
              pop.hide()
              error.set(writeStyle(runtime, { blockId, part }, override.variant, tokens, prop, null))
            }}
          >
            Remove the {name} value
          </button>
        </div>
      </Popover>
    </>
  )
}

/** True when any of `props` has a value at the current variant (set, from a shorthand, or inherited). */
export function useAnyValue(props: string[]): boolean {
  const { read } = useStyles()
  return props.some((p) => read.get(p) !== null)
}

/**
 * A collapsible group inside a section ("As a child", "More sizing"). It starts open when one of
 * its `props` has a value, so a set value is never hidden.
 */
export function SubSection({ title, props, children }: { title: string; props: string[]; children: ReactNode }) {
  const hasValue = useAnyValue(props)
  const [open, setOpen] = useState(hasValue)
  return (
    <div className="builder-styles__sub" data-open={open}>
      <button type="button" className="builder-styles__sub-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="builder-styles__chevron">
          <ChevronIcon />
        </span>
        {title}
      </button>
      {open && <div className="builder-styles__sub-body">{children}</div>}
    </div>
  )
}

export function ResetButton({ prop }: { prop: string }) {
  const { isSet, set, def, value, mixed } = useProp(prop)
  return (
    <button
      type="button"
      className="builder-styles__reset"
      hidden={!isSet && !mixed}
      onClick={() => set(null)}
      data-tooltip={mixed ? 'Remove it from every selected block' : isSet && value ? `Remove ${value.className}` : undefined}
      aria-label={`Reset ${def?.label ?? prop}`}
    >
      <ResetIcon />
    </button>
  )
}

/**
 * A property label. Blue when a class sets it at this screen size and state, amber when the value
 * is inherited (a smaller size, the default state or a shorthand). Hover says what the control does
 * (`hint`, with the CSS name) and which class sets the value. A dot follows it when a wider screen
 * size overrides the value on the canvas.
 */
export function PropLabel({
  prop,
  label,
  hint = PROP_HINTS[prop],
  className = 'builder-styles__label',
}: {
  prop: string
  label: string
  hint?: string
  className?: string
}) {
  const { value, mixed } = useProp(prop)
  const tooltip = [hint, mixed ? 'The selected blocks have different values' : sourceHint(value)].filter(Boolean).join('\n')
  return (
    <span className="builder-styles__label-cell" data-source={mixed ? 'mixed' : (value?.source ?? 'none')}>
      <span className={className} data-tooltip={tooltip || undefined} data-tooltip-side="top">
        {label}
      </span>
      <OverrideMark prop={prop} />
    </span>
  )
}

/**
 * Label, control and reset button in one line. Hidden when the class model has no such property.
 * `hint` replaces the label's standard hint (`PROP_HINTS`).
 */
export function Row({ prop, label, hint, children }: { prop: string; label?: string; hint?: string; children?: ReactNode }) {
  const { def } = useProp(prop)
  if (!def) return null
  return (
    <div className="builder-styles__row">
      <PropLabel prop={prop} label={label ?? def.label} hint={hint ?? PROP_HINTS[prop]} />
      <div className="builder-styles__control">{children ?? <AutoControl prop={prop} />}</div>
      <ResetButton prop={prop} />
    </div>
  )
}

/** Picks a control from the property kind. */
export function AutoControl({ prop }: { prop: string }) {
  const { def } = useProp(prop)
  const { tokens } = useStyles()
  if (!def) return null
  switch (def.kind) {
    case 'enum':
      return <EnumSelect prop={prop} />
    case 'color':
      return <ColorField prop={prop} />
    default:
      return <ValueInput prop={prop} suggestions={suggestionsFor(def, tokens)} />
  }
}

/** Suggestions for a value input, from the property kind. */
export function suggestionsFor(def: StylePropertyDef, tokens: StyleTokens): Suggestion[] {
  switch (def.kind) {
    case 'spacing':
      return spacingSuggestions(tokens)
    case 'token':
      return tokenSuggestions(tokens, def)
    case 'enum':
      return cached(def, 'options', () => (def.options ?? []).map((o) => ({ value: o.value, hint: o.label === o.value ? undefined : o.label })))
    default: {
      const values = Object.entries(NUMBER_VALUES).find(([prefix]) => def.id.startsWith(prefix))?.[1]
      return values ? cached(def, 'numbers', () => values.map((value) => ({ value }))) : []
    }
  }
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i))

/** Common values for "number" properties, by property id prefix. */
const NUMBER_VALUES: Record<string, string[]> = {
  'border-width': ['0', '1', '2', '4', '8'],
  'grid-cols': [...range(1, 12), 'none', 'subgrid'],
  'grid-rows': [...range(1, 6), 'none', 'subgrid'],
  'col-span': [...range(1, 12), 'full'],
  'row-span': [...range(1, 6), 'full'],
  grow: ['0', '1'],
  shrink: ['0', '1'],
  order: ['first', 'last', 'none', ...range(1, 12)],
  'z-index': ['auto', '0', '10', '20', '30', '40', '50'],
}

// ---------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------

const suggestionCache = new WeakMap<object, Map<string, Suggestion[]>>()

function cached(owner: object, key: string, build: () => Suggestion[]): Suggestion[] {
  let map = suggestionCache.get(owner)
  if (!map) suggestionCache.set(owner, (map = new Map()))
  let list = map.get(key)
  if (!list) map.set(key, (list = build()))
  return list
}

/** The theme's design variables of one type, with their values, under "Variables". */
export function variableSuggestions(tokens: StyleTokens, type: 'color' | 'size' | 'font'): Suggestion[] {
  return (tokens.variables ?? []).filter((v) => v.type === type).map((v) => ({ value: v.name, hint: shortValue(v.value), group: 'Variables' }))
}

/** The variables first, then the other values (without the variables) under `group`. */
function variablesFirst(variables: Suggestion[], rest: Suggestion[], group: string): Suggestion[] {
  if (variables.length === 0) return rest
  const names = new Set(variables.map((v) => v.value))
  return [...variables, ...rest.filter((s) => !names.has(s.value)).map((s) => ({ ...s, group: s.group ?? group }))]
}

/** Spacing scale keys with their pixel size: "4 · 16px". The size variables come first. */
export function spacingSuggestions(tokens: StyleTokens): Suggestion[] {
  return cached(tokens, 'spacing', () =>
    variablesFirst(
      variableSuggestions(tokens, 'size'),
      tokens.spacing.map((key) => {
        if (key === 'px') return { value: key, hint: '1px' }
        const n = Number(key)
        return { value: key, hint: Number.isFinite(n) ? `${n * 4}px` : undefined }
      }),
      'Scale',
    ),
  )
}

export function tokenSuggestions(tokens: StyleTokens, def: StylePropertyDef): Suggestion[] {
  const list = def.tokens ? tokens[def.tokens] : undefined
  if (!list) return []
  return cached(tokens, `token:${def.tokens}`, () => {
    // Sizes in rem show in pixels: "5xl" 48px.
    const all = list.map((t) => ({ value: t.name, hint: pixelText(t.value) ?? shortValue(t.value) }))
    return def.tokens === 'fonts' ? variablesFirst(variableSuggestions(tokens, 'font'), all, 'Theme') : all
  })
}

const SIZE_KEYWORDS = ['auto', 'full', 'screen', 'svh', 'dvh', 'fit', 'min', 'max', 'px']
const FRACTIONS = ['1/2', '1/3', '2/3', '1/4', '3/4', '1/5', '2/5', '3/5', '4/5', '1/6', '5/6']

/** Width and height values: keywords, fractions, then the spacing scale. Max width adds containers. */
export function sizeSuggestions(tokens: StyleTokens, withContainers: boolean): Suggestion[] {
  return cached(tokens, `size:${withContainers}`, () => {
    const variables = variableSuggestions(tokens, 'size')
    const names = new Set(variables.map((v) => v.value))
    return variablesFirst(
      variables,
      [
        ...SIZE_KEYWORDS.map((value) => ({ value, hint: SIZE_HINTS[value] })),
        ...(withContainers ? tokens.containers.map((t) => ({ value: t.name, hint: pixelText(t.value) ?? shortValue(t.value) })) : []),
        ...FRACTIONS.map((value) => ({ value, hint: fractionPercent(value) ?? undefined })),
        ...spacingSuggestions(tokens).filter((s) => s.value !== 'px' && !names.has(s.value)).map(({ group: _group, ...s }) => s),
      ],
      'Sizes',
    )
  })
}

function shortValue(value: string): string {
  return value.length > 28 ? `${value.slice(0, 26)}…` : value
}

/**
 * A value's size for the hint inside its input: a spacing step or a fraction ("4" is 16px, "1/2"
 * is 50%), or a theme size in rem ("5xl" is 48px). Null for anything else.
 */
export function pixelHint(def: StylePropertyDef, value: StyleValue | null, tokens: StyleTokens): string | null {
  if (!value) return null
  let text: string | null = null
  if (def.kind === 'spacing') text = spacingPixels(value.value) ?? fractionPercent(value.value)
  else if (def.kind === 'token' && def.tokens) {
    const list = tokens[def.tokens] as Array<{ name: string; value: string }> | undefined
    const token = list?.find((t) => t.name === value.value)
    text = token ? pixelText(token.value) : null
  }
  return text && value.negative ? `-${text}` : text
}

// ---------------------------------------------------------------------------
// Value input (combobox)
// ---------------------------------------------------------------------------

/**
 * Text input with a suggestion list. Commits on Enter, on blur and on picking a suggestion.
 * An unset property shows the inherited value as a dimmed placeholder.
 */
export function ValueInput({
  prop,
  suggestions,
  cell = false,
  placeholder,
}: {
  prop: string
  suggestions: Suggestion[]
  /** Compact centered style for the box model. */
  cell?: boolean
  placeholder?: string
}) {
  const { def, value, isSet, set, override, mixed } = useProp(prop)
  const { tokens } = useStyles()
  const undoKeys = useUndoKeys()
  const listId = useId()
  const pop = usePopover('manual', true)
  const [draft, setDraft] = useState<string | null>(null)
  const [active, setActive] = useState(-1)
  // Escape blurs the input; the blur must not commit the abandoned draft.
  const cancelled = useRef(false)

  const shown = isSet ? displayValue(value) : ''
  const query = draft !== null && draft !== shown ? draft : ''
  const items = useMemo(() => filterSuggestions(suggestions, query), [suggestions, query])

  const commit = (text: string) => {
    setDraft(null)
    if (text.trim() === shown) return
    const parsed = parseTyped(text, def)
    // The input shows "[1.02]" as "1.02". An edit to "1.05" stays arbitrary: it must not become
    // the scale key "1.05". Listed scale values ("1.5") stay scale values.
    const wasArbitrary = isSet && Boolean(value?.value.startsWith('['))
    const listed = suggestions.some((s) => s.value === parsed.value)
    const kept = wasArbitrary && parsed.value && DECIMAL.test(parsed.value) && !listed ? `[${parsed.value}]` : parsed.value
    set(kept, { negative: parsed.negative })
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // While typing, Ctrl+Z stays the input's own undo.
    if (draft === null && undoKeys(e)) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!pop.open) pop.show(e.currentTarget)
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((i) => Math.max(0, Math.min(items.length - 1, i + step)))
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const picked = pop.open && active >= 0 ? items[active] : undefined
      commit(picked ? picked.value : (draft ?? shown))
      pop.hide()
      return
    }
    if (e.key === 'Escape') {
      e.stopPropagation()
      cancelled.current = true
      setDraft(null)
      pop.hide()
      e.currentTarget.blur()
    }
  }

  if (!def) return null
  const inheritedText = !isSet ? displayValue(value) : ''
  // Box model cells have no label: the tooltip names the side and where its value comes from.
  const cellHint = [def.label, mixed ? 'The selected blocks have different values' : override ? overrideHint(override) : sourceHint(value)].filter(Boolean).join('\n')
  // The size of a scale step at the input's end ("5xl" 48px). Not while typing, not in box model cells.
  const sizeHint = cell || draft !== null ? null : pixelHint(def, value, tokens)

  const input = (
    <input
        className={cell ? 'builder-styles__cell' : 'builder-styles__input'}
        data-source={value?.source ?? 'none'}
        data-overridden={override ? true : undefined}
        value={draft ?? shown}
        placeholder={mixed ? (cell ? 'mix' : 'Mixed') : inheritedText || placeholder || (cell ? '–' : '')}
        data-tooltip={cell ? cellHint : undefined}
        aria-label={def.label}
        role="combobox"
        aria-expanded={pop.open}
        aria-controls={listId}
        autoComplete="off"
        spellCheck={false}
        onFocus={(e) => {
          e.currentTarget.select()
          if (suggestions.length > 0) pop.show(e.currentTarget)
          const current = suggestions.findIndex((s) => s.value === (shown || inheritedText))
          setActive(current)
        }}
        onBlur={(e) => {
          pop.hide()
          if (draft !== null && !cancelled.current) commit(e.currentTarget.value)
          cancelled.current = false
        }}
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          setDraft(e.target.value)
          setActive(0)
          if (!pop.open && suggestions.length > 0) pop.show(e.currentTarget)
        }}
        onKeyDown={onKeyDown}
      />
  )

  return (
    <>
      {cell ? (
        input
      ) : (
        <span className="builder-styles__input-wrap" data-hint={sizeHint ? '' : undefined}>
          {input}
          {sizeHint && (
            <span className="builder-styles__input-hint" data-source={value?.source ?? 'none'} aria-hidden="true">
              {sizeHint}
            </span>
          )}
        </span>
      )}
      {suggestions.length > 0 && (
        <Popover {...pop.props} className="builder-styles__popover--list">
          <div id={listId}>
            {pop.open && (
              <SuggestList
                items={items}
                active={active}
                onHover={setActive}
                onPick={(item) => {
                  commit(item.value)
                  pop.hide()
                }}
              />
            )}
          </div>
        </Popover>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Enum controls
// ---------------------------------------------------------------------------

/** Option values may be the suffix ("row") or the full utility ("flex-row"). Match both. */
export function findOption(def: StylePropertyDef | undefined, names: string[]) {
  const options = def?.options ?? []
  return options.find((o) => names.includes(o.value)) ?? options.find((o) => names.some((n) => o.value.endsWith(`-${n}`)))
}

export function EnumSelect({ prop }: { prop: string }) {
  const { def, value, isSet, set } = useProp(prop)
  const undoKeys = useUndoKeys()
  if (!def?.options) return null
  const inherited = !isSet && value ? def.options.find((o) => o.value === value.value)?.label ?? value.value : null
  return (
    <Select
      size="compact"
      options={def.options}
      value={isSet && value ? value.value : null}
      onValueChange={set}
      emptyLabel={inherited ? `${inherited} (inherited)` : '–'}
      data-source={value?.source ?? 'none'}
      aria-label={def.label}
      onKeyDown={undoKeys}
    />
  )
}

/**
 * One option of a segmented control: an icon, a short glyph (`text`, such as "Aa"), or else the
 * `label` as a word. `hint` says what it does, after the label in the tooltip.
 */
export type SegmentItem = { match: string[]; label: string; icon?: ReactNode; text?: string; hint?: string }

/**
 * Buttons for the common options. When the property has options that are not in `items`, a "…"
 * button opens a list of every option. It is highlighted while one of those options is active.
 */
export function Segmented({ prop, items, rotate }: { prop: string; items: SegmentItem[]; rotate?: 90 | -90 }) {
  const { def, value, isSet, set } = useProp(prop)
  if (!def?.options) return null
  const shownItems = items.flatMap((item) => {
    const option = findOption(def, item.match)
    return option ? [{ ...item, option }] : []
  })
  const covered = new Set(shownItems.map((i) => i.option.value))
  const extra = def.options.some((o) => !covered.has(o.value))
  const extraActive = !!value && !covered.has(value.value)
  const extraLabel = extraActive ? (def.options.find((o) => o.value === value.value)?.label ?? value.value) : null

  return (
    <div className="builder-styles__segmented-wrap">
      <fieldset className="builder-styles__segmented" aria-label={def.label}>
        {shownItems.map(({ option, label, icon, text, hint }) => {
          const active = value?.value === option.value
          return (
            <button
              key={option.value}
              type="button"
              className="builder-styles__segment"
              aria-pressed={active}
              data-source={active ? value?.source : undefined}
              data-kind={icon ? 'icon' : text ? 'glyph' : 'word'}
              data-tooltip={hint ? `${label}: ${hint}` : label}
              aria-label={label}
              onClick={() => set(active && isSet ? null : option.value)}
            >
              {icon ? (
                <span className="builder-styles__segment-icon" style={rotate ? { rotate: `${rotate}deg` } : undefined}>
                  {icon}
                </span>
              ) : (
                <span className="builder-styles__segment-text">{text ?? label}</span>
              )}
            </button>
          )
        })}
      </fieldset>
      {extra && (
        <Select
          size="compact"
          className="builder-styles__more"
          options={def.options}
          // The list marks the current value, also when a button above shows it.
          value={value ? value.value : null}
          onValueChange={set}
          emptyLabel={isSet ? '–' : undefined}
          trigger={<Icon name="more" size={14} />}
          tooltip={extraLabel ? `More options: ${extraLabel}` : 'More options'}
          data-active={extraActive || undefined}
          data-source={extraActive ? value?.source : 'none'}
          aria-label={`More ${def.label} options`}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Slider
// ---------------------------------------------------------------------------

/** A slider for numeric scales such as opacity (0–100 in steps of 5). Grey while not set here. */
export function SliderControl({ prop, min, max, step, unit = '' }: { prop: string; min: number; max: number; step: number; unit?: string }) {
  const { def, value, isSet, set } = useProp(prop)
  if (!def) return null
  const n = value && /^\d+$/.test(value.value) ? Number(value.value) : max
  return (
    <div className="builder-styles__slider">
      <Slider value={n} min={min} max={max} step={step} muted={!isSet} aria-label={def.label} onValueChange={(next) => set(String(next))} />
      <span className="builder-styles__slider-value" data-source={value?.source ?? 'none'}>
        {value ? `${displayValue(value)}${/^\d+$/.test(value.value) ? unit : ''}` : `${max}${unit}`}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Position grid
// ---------------------------------------------------------------------------

/** The nine cells of the object-position grid, row by row. Old corner names light the same cell. */
const POSITION_CELLS: Array<{ value: string; label: string; also?: string }> = [
  { value: 'top-left', label: 'Top left', also: 'left-top' },
  { value: 'top', label: 'Top' },
  { value: 'top-right', label: 'Top right', also: 'right-top' },
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Centre' },
  { value: 'right', label: 'Right' },
  { value: 'bottom-left', label: 'Bottom left', also: 'left-bottom' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'bottom-right', label: 'Bottom right', also: 'right-bottom' },
]

/**
 * A 3 x 3 grid for a position property (object-position), and a value input for any other
 * position, such as "25% 75%". A click on the active cell clears it.
 */
export function PositionGrid({ prop }: { prop: string }) {
  const { def, value, isSet, set } = useProp(prop)
  const { tokens } = useStyles()
  if (!def) return null
  return (
    <div className="builder-styles__position">
      <fieldset className="builder-styles__position-grid" aria-label={def.label}>
        {POSITION_CELLS.map((cell) => {
          const active = value?.value === cell.value || (cell.also !== undefined && value?.value === cell.also)
          return (
            <button
              key={cell.value}
              type="button"
              className="builder-styles__position-cell"
              aria-pressed={active}
              data-source={active ? value?.source : undefined}
              data-tooltip={cell.label}
              aria-label={cell.label}
              onClick={() => set(active && isSet ? null : cell.value)}
            />
          )
        })}
      </fieldset>
      <ValueInput prop={prop} suggestions={suggestionsFor(def, tokens)} placeholder="25% 75%" />
    </div>
  )
}
