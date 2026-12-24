'use client'

// The rows under the state select while a state other than Default is edited: which block's hover
// counts ("On parent hover"), and whether the change glides.

import { getBlockDefinition } from '../../../core'
import { hoverGroupChanges, isHoverGroup, isSmooth, withSmooth } from '../../../core/styles/group'
import type { Block } from '../../../core/types'
import { ancestors, storesClasses } from '../actions'
import { blockSummary } from '../names'
import { clipName } from '../notify'
import { useRuntime, type Runtime } from '../runtime'
import { useEditor } from '../store'
import { Select } from '../ui/Select'
import { sameItems } from '../valueStore'
import { useStyles } from './context'

/** The blocks around `blockId` that can hold classes, outermost first. */
function boxesAround(runtime: Runtime, blockId: string): Block[] {
  return ancestors(runtime.store.getState().layout, blockId)
    .slice(0, -1)
    .filter((b) => storesClasses(runtime, b.type) && getBlockDefinition(runtime.config.blocks, b.type)?.styles !== false)
}

/** Makes `chosen` the block whose hover counts for `blockId`: one undo step. */
function listenTo(runtime: Runtime, blockId: string, chosen: string) {
  const changes = hoverGroupChanges(boxesAround(runtime, blockId), blockId, chosen)
  if (changes.length > 0) runtime.store.apply(changes.map(({ id, className }) => ({ type: 'update', id, className: className || null })))
}

/** "On parent hover" was picked: the closest box counts, unless one is marked already. */
export function startParentHover(runtime: Runtime, blockId: string) {
  const boxes = boxesAround(runtime, blockId)
  const closest = boxes.at(-1)
  if (closest && !boxes.some((b) => isHoverGroup(b.className))) listenTo(runtime, blockId, closest.id)
}

export function StateOptions() {
  const runtime = useRuntime()
  const { blockId, className, variant, editingClass, update } = useStyles()
  const boxes = useEditor(runtime.store, (s) => (s.layout ? boxesAround(runtime, blockId) : []), sameItems)
  if (variant.state === 'default') return null
  const chosen = boxes.findLast((b) => isHoverGroup(b.className))
  return (
    <div className="builder-styles__state-options">
      {variant.state === 'group-hover' && !editingClass && (
        boxes.length === 0 ? (
          <p className="builder-styles__hint">No block is around this one, so there is no parent to hover.</p>
        ) : (
          <div className="builder-styles__row">
            <span className="builder-styles__label-cell">
              <span className="builder-styles__label" data-tooltip="The style shows while the pointer is anywhere on this block" data-tooltip-side="top">
                Hover on
              </span>
            </span>
            <Select
              size="compact"
              aria-label="The block whose hover counts"
              options={boxes.toReversed().map((b) => ({ value: b.id, label: clipName(blockSummary(b, runtime.blockLabel(b.type))) }))}
              value={chosen?.id ?? null}
              placeholder="Pick a block"
              onValueChange={(id) => id && listenTo(runtime, blockId, id)}
            />
            <span />
          </div>
        )
      )}
      <div className="builder-styles__row">
        <span className="builder-styles__label-cell">
          <span className="builder-styles__label" data-tooltip="A short transition, so colours and sizes glide" data-tooltip-side="top">
            Change
          </span>
        </span>
        <label className="builder-styles__control builder-styles__check">
        <input
          type="checkbox"
          checked={isSmooth(className)}
          onChange={(e) => {
            const on = e.target.checked
            update('smooth', (classes) => withSmooth(classes, on))
          }}
        />
        Smoothly
        </label>
        <span />
      </div>
    </div>
  )
}
