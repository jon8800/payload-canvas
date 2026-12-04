'use client'

// The buttons at both ends of the canvas status bar that hide and show the side panels. Each sits
// next to the panel it controls, so it stays in the same place while the panel is hidden.

import { isMac } from '../menu/keys'
import { useRuntime } from '../runtime'
import { useValue } from '../valueStore'
import { hiddenPanels, panelsKeyText, togglePanels } from './collapse'
import { LayoutIcon } from './icons'
import type { PanelId } from './panels'

const NAMES: Record<PanelId, string> = { left: 'left panel', right: 'right panel' }

export function PanelToggle({ panel }: { panel: PanelId }) {
  const runtime = useRuntime()
  const hidden = useValue(hiddenPanels(runtime))[panel]
  const action = `${hidden ? 'Show' : 'Hide'} the ${NAMES[panel]}`
  const side = panel === 'left' ? 'Left' : 'Right'
  return (
    <button
      type="button"
      className="builder-editor__icon-button builder-editor__icon-button--small builder-panel-toggle"
      aria-label={action}
      data-tooltip={`${action}\n${panelsKeyText(isMac())} hides or shows both`}
      data-tooltip-side="top"
      onClick={() => togglePanels(runtime, panel)}
    >
      <LayoutIcon name={`panel${side}${hidden ? 'Hidden' : 'Shown'}`} size={16} />
    </button>
  )
}
