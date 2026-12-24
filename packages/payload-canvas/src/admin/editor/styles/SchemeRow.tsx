'use client'

// The colour scheme of a block (Theme > Colour schemes): every theme colour inside follows. It is
// the HTML attribute `data-scheme`, so it goes to every selected block and works for any block.

import { useConfig } from '@payloadcms/ui'

import { findBlock } from '../../../core'
import { SCHEME_ATTRIBUTE, type SchemeToken } from '../../../theme/schemes'
import { storesBuilderData } from '../actions'
import { useContentMode } from '../contentMode'
import { useRuntime } from '../runtime'
import { allSelected } from '../selection'
import { useEditor } from '../store'
import { Select } from '../ui/Select'
import { useStyles } from './context'

/** The scheme's background, text and brand colour, as a small picture of it. */
function Swatch({ scheme }: { scheme: SchemeToken }) {
  return (
    <span className="builder-styles__scheme" style={{ background: scheme.background, color: scheme.foreground }} aria-hidden="true">
      Aa
      <span style={{ background: scheme.primary }} />
    </span>
  )
}

export function SchemeRow() {
  const runtime = useRuntime()
  const { config } = useConfig()
  const { blockId, part, editingClass, tokens } = useStyles()
  const value = useEditor(runtime.store, (s) => findBlock(s.layout, blockId)?.attrs?.data?.[SCHEME_ATTRIBUTE] ?? null)
  const contentMode = useContentMode(runtime)
  const schemes = tokens.schemes ?? []
  if (part || editingClass || contentMode || !runtime.config.themeEndpoint || !storesBuilderData(runtime)) return null
  const set = (id: string | null) => {
    const { layout } = runtime.store.getState()
    runtime.store.apply(
      [...new Set([...allSelected(runtime.store.getState()), blockId])].map((target) => {
        const { [SCHEME_ATTRIBUTE]: _old, ...data } = findBlock(layout, target)?.attrs?.data ?? {}
        const next = id ? { ...data, [SCHEME_ATTRIBUTE]: id } : data
        return { type: 'update', id: target, attrs: { data: Object.keys(next).length > 0 ? next : null } }
      }),
    )
  }
  const gone = value !== null && !schemes.some((s) => s.id === value)
  return (
    <div className="builder-styles__row">
      <span className="builder-styles__label-cell" data-source={value ? 'set' : 'none'}>
        <span className="builder-styles__label" data-tooltip="Another set of the site's colours for this block and everything in it" data-tooltip-side="top">
          Scheme
        </span>
      </span>
      {schemes.length === 0 && !value ? (
        <a className="builder-styles__link" href={`${config.routes.admin}/globals/${themeSlug(runtime.config)}`} target="_blank" rel="noreferrer">
          Add a colour scheme
        </a>
      ) : (
        <Select
          size="compact"
          aria-label="Colour scheme"
          emptyLabel="Same as the page"
          value={value}
          onValueChange={set}
          options={[...schemes.map((s) => ({ value: s.id, label: s.label, suffix: <Swatch scheme={s} /> })), ...(gone ? [{ value, label: `${value} (deleted)` }] : [])]}
        />
      )}
      <span />
    </div>
  )
}

const themeSlug = (config: { themeSlug?: string }) => config.themeSlug ?? 'theme-settings'
