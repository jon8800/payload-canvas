'use client'

// The last section of the Styles panel, for developers: the classes field of the block (or part)
// and, while the controls edit an editable class, its other classes and its custom CSS. Closed by
// default; this browser remembers whether it is open.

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

/** `count`: the classes the field shows as chips, in the heading so a closed section still says it has some. */
export function CodeSection({ count, children }: { count: number; children: ReactNode }) {
  const open = useValue(codeOpen)
  return (
    <section className="builder-styles__section builder-styles__section--code" data-open={open}>
      <button type="button" className="builder-styles__section-head" aria-expanded={open} onClick={() => codeOpen.set(!open)}>
        <span className="builder-styles__chevron">
          <I.ChevronIcon />
        </span>
        Code
        <span className="builder-styles__section-note">{count > 0 ? (count === 1 ? '1 class' : `${count} classes`) : 'Classes and CSS'}</span>
      </button>
      {open && <div className="builder-styles__section-body">{children}</div>}
    </section>
  )
}
