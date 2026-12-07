'use client'

// The last section of the Styles panel, for developers: the classes field of the block (or part)
// and, while the controls edit an editable class, its other classes and its custom CSS. Closed by
// default; this browser remembers whether it is open. The heading counts the classes, so a closed
// section still says it has some, and holds the classes' "⋯" menu (`actions`), so the section has
// one heading only.

import type { ReactNode } from 'react'

import { createValueStore, useValue } from '../valueStore'
import * as I from './icons'

const STORAGE_KEY = 'payload-builder:styles-code-open'

function readOpen(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'open'
  } catch {
    return false
  }
}

const codeOpen = createValueStore<boolean>(typeof window === 'undefined' ? false : readOpen())
codeOpen.subscribe(() => {
  try {
    if (codeOpen.get()) localStorage.setItem(STORAGE_KEY, 'open')
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage blocked: the choice lasts for this session only.
  }
})

/** Opens the Code section (a menu action that changes what it shows, such as "Edit as text"). */
export function openCodeSection() {
  codeOpen.set(true)
}

/** The heading's note: how many classes the field shows as chips (classes no control above shows, and editable classes). */
export function codeNote(count: number): string {
  if (count === 0) return 'No other classes'
  return count === 1 ? '1 class' : `${count} classes`
}

/**
 * `count`: the classes the field shows as chips. `actions`: buttons at the end of the heading
 * (the classes' "⋯" menu), shown whether the section is open or closed.
 */
export function CodeSection({ count, actions, children }: { count: number; actions?: ReactNode; children: ReactNode }) {
  const open = useValue(codeOpen)
  return (
    <section className="builder-styles__section builder-styles__section--code" data-open={open}>
      <div className="builder-styles__section-row">
        <button
          type="button"
          className="builder-styles__section-head"
          aria-expanded={open}
          data-tooltip="Tailwind classes and your site’s own classes"
          data-tooltip-side="top"
          onClick={() => codeOpen.set(!open)}
        >
          <span className="builder-styles__chevron">
            <I.ChevronIcon />
          </span>
          Code
          <span className="builder-styles__section-note">{codeNote(count)}</span>
        </button>
        {actions}
      </div>
      {open && <div className="builder-styles__section-body">{children}</div>}
    </section>
  )
}
