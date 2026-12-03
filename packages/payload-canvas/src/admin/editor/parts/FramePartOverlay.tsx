'use client'

// Parts of the page frame that show other builder documents (the site's header and footer) on
// the canvas overlay: a dashed outline on hover and selection, a name tag that says the part is
// read only here, and one action: open the part in the builder.

import type { CSSProperties } from 'react'

import type { Rect } from '../../../core/types'
import { Icon } from '../icons'
import { useRuntime } from '../runtime'
import { useValue } from '../valueStore'
import { useOpenPart } from './open'
import { partRect, samePart } from './select'

type TagProps = { className: string; style?: CSSProperties }

const box = (rect: Rect): CSSProperties => ({ left: rect.x, top: rect.y, width: rect.width, height: rect.height })

export function FramePartOverlay({ tagProps, zoom }: { tagProps: (rect: Rect, modifier?: string) => TagProps; zoom: number }) {
  const runtime = useRuntime()
  const hovered = useValue(runtime.frameParts.hovered)
  const selected = useValue(runtime.frameParts.selected)
  const measurement = useValue(runtime.measurement)
  const drag = useValue(runtime.drag)
  const open = useOpenPart()
  if (drag) return null
  const hoverRect = hovered && !samePart(hovered, selected) ? partRect(measurement?.parts, hovered) : null
  const selectedRect = partRect(measurement?.parts, selected)

  return (
    <>
      {hovered && hoverRect && (
        <div className="builder-editor__hover builder-editor__hover--region" style={box(hoverRect)}>
          <span {...tagProps(hoverRect, 'hover')}>
            <Icon name="lock" size={12} />
            {hovered.label}
          </span>
        </div>
      )}
      {selected && selectedRect && (
        <>
          <div className="builder-editor__selection builder-editor__selection--region" style={box(selectedRect)}>
            <span {...tagProps(selectedRect)} data-tooltip="Shown on this page from its own document. Edit it in the builder.">
              <Icon name="lock" size={12} />
              {selected.label}
              <span className="builder-editor__tag-note">Read only</span>
            </span>
          </div>
          <div
            className={`builder-editor__actions builder-editor__actions--${selectedRect.y * zoom >= 26 ? 'above' : 'inside'}`}
            style={{ left: selectedRect.x + selectedRect.width, top: selectedRect.y }}
          >
            <button
              type="button"
              className="builder-editor__action builder-editor__action--text"
              aria-label={`Edit ${selected.label} in the builder`}
              data-tooltip="Open it in the builder. Back returns here."
              onClick={() => open(selected)}
            >
              <Icon name="compose" size={14} />
              Edit {selected.label}
            </button>
          </div>
        </>
      )}
    </>
  )
}
