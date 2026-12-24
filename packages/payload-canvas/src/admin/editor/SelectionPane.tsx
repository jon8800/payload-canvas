'use client'

// The inspector while several blocks are selected: what is selected, the actions on all of them,
// and the Styles panel. A style set there goes to every selected block (styles/context.ts).

import { findBlock, getBlockDefinition } from '../../core'
import type { Block } from '../../core/types'
import { canGroup, copySelection, duplicateSelection, groupSelection, removeSelection, storesBuilderData, storesClasses, toggleSelectionHidden } from './actions'
import { BlockIcon, Icon, type IconName } from './icons'
import { BLOCK_KEYS, keyText } from './menu/keys'
import { blockName, blockPreview, componentMark } from './names'
import { useRuntime } from './runtime'
import { allSelected } from './selection'
import { useEditor } from './store'
import { StylesPanel } from './styles/StylesPanel'
import { sameItems } from './valueStore'
import './selection.css'

/** Names shown before "and 4 more". */
const SHOWN = 8

export function SelectionPane() {
  const runtime = useRuntime()
  const blocks = useEditor(
    runtime.store,
    (s) => allSelected(s).flatMap((id) => findBlock(s.view, id) ?? []),
    sameItems,
  )
  const takesStyles = (block: Block) => storesClasses(runtime, block.type) && getBlockDefinition(runtime.config.blocks, block.type)?.styles !== false
  // The panel reads the block picked last that has styles.
  const styled = blocks.findLast(takesStyles)
  const styledCount = blocks.filter(takesStyles).length
  const hidden = blocks.every((b) => b.hidden)
  const actions: { icon: IconName; label: string; keys: readonly string[]; run: () => void }[] = [
    ...(canGroup(runtime) ? [{ icon: 'stack' as const, label: 'Group', keys: BLOCK_KEYS.group, run: () => groupSelection(runtime) }] : []),
    { icon: 'duplicate', label: 'Duplicate', keys: BLOCK_KEYS.duplicate, run: () => duplicateSelection(runtime) },
    { icon: 'copy', label: 'Copy', keys: BLOCK_KEYS.copy, run: () => void copySelection(runtime) },
    ...(storesBuilderData(runtime)
      ? [{ icon: hidden ? ('eye' as const) : ('eyeOff' as const), label: hidden ? 'Show' : 'Hide', keys: BLOCK_KEYS.hide, run: () => toggleSelectionHidden(runtime) }]
      : []),
    { icon: 'delete', label: 'Delete', keys: BLOCK_KEYS.delete, run: () => removeSelection(runtime) },
  ]

  return (
    <div className="builder-editor__block-pane builder-selection">
      <div className="builder-editor__block-head">
        <span className="builder-editor__block-icon">
          <Icon name="layers" size={16} />
        </span>
        <span className="builder-editor__block-name">
          <output className="builder-editor__block-title">
            {blocks.length} blocks selected
          </output>
        </span>
        <button type="button" className="builder-editor__icon-button" aria-label="Clear the selection" data-tooltip="Clear the selection · Esc" onClick={() => runtime.store.select(null)}>
          <Icon name="close" />
        </button>
      </div>
      <div className="builder-selection__actions" role="toolbar" aria-label="Actions for the selected blocks">
        {actions.map((action) => (
          <button key={action.label} type="button" className="builder-selection__action" data-danger={action.icon === 'delete' || undefined} data-tooltip={keyText(action.keys)} onClick={action.run}>
            <Icon name={action.icon} size={16} />
            {action.label}
          </button>
        ))}
      </div>
      <ul className="builder-selection__list" aria-label="Selected blocks">
        {blocks.slice(0, SHOWN).map((block) => {
          // The icon says the type, so the chip shows what tells the blocks apart: their text.
          const type = blockName(block, runtime.blockLabel(block.type))
          const name = blockPreview(block) || type
          return (
            <li key={block.id} className="builder-selection__item" {...componentMark(block)}>
              <button type="button" className="builder-selection__name" data-tooltip={`Select only this ${type}`} onClick={() => runtime.store.select(block.id)}>
                <BlockIcon name={runtime.blockIcon(block.type)} size={12} />
                <span>{name}</span>
              </button>
              <button type="button" className="builder-selection__remove" aria-label={`Take ${name} out of the selection`} onClick={() => runtime.store.toggleSelected(block.id)}>
                <Icon name="close" size={10} />
              </button>
            </li>
          )
        })}
        {blocks.length > SHOWN && <li className="builder-selection__more">and {blocks.length - SHOWN} more</li>}
      </ul>
      {styled ? (
        <div className="builder-editor__fields">
          <p className="builder-editor__hint">
            {styledCount === blocks.length ? 'A style you set changes every selected block.' : `A style you set changes ${styledCount} of the ${blocks.length} blocks. The others have no styles.`}
          </p>
          <StylesPanel key={styled.id} block={styled} />
        </div>
      ) : (
        <p className="builder-editor__hint">These blocks have no styles to change.</p>
      )}
    </div>
  )
}
