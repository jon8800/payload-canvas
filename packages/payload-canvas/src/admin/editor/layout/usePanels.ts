'use client'

// The editor side of hiding the side panels (collapse.ts): which panels are hidden, the Ctrl+\ key
// on the admin document, and showing the right panel when something opens in it. `EditorPanels`
// calls it and puts `data-hide-left` / `data-hide-right` on the editor's body; layout.scss hides the panels.

import { useEffect } from 'react'

import { renameRequest } from '../menu/requests'
import type { Runtime } from '../runtime'
import { useValue } from '../valueStore'
import { bindPanelsKey, hiddenPanels, showPanel, type HiddenPanels } from './collapse'

export function usePanels(runtime: Runtime): HiddenPanels {
  const hidden = useValue(hiddenPanels(runtime))
  useEffect(() => bindPanelsKey(runtime, document), [runtime])

  // Opening something that lives in the right panel shows it: another inspector tab, the assistant
  // (Ctrl+I), comment mode, a rename in the inspector. The left panel's tabs show the left panel
  // themselves (`selectLeftTab`).
  useEffect(() => {
    const showRight = () => showPanel(runtime, 'right')
    const rename = renameRequest(runtime)
    const offs = [
      runtime.inspectorTab.subscribe(showRight),
      runtime.assistantFocus.subscribe(showRight),
      runtime.comments?.mode.subscribe(() => {
        if (runtime.comments?.mode.get()) showRight()
      }),
      rename.subscribe(() => {
        if (rename.get()?.where === 'inspector') showRight()
      }),
    ]
    return () => {
      for (const off of offs) off?.()
    }
  }, [runtime])

  return hidden
}
