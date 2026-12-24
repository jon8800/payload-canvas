'use client'

// An A/B test on the editor's canvas: one version shows at a time, with a small A | B switch over
// it. Selecting a block (on the canvas or in Layers) shows the version that holds it. Without boxes
// of its own, as on the site, so the page looks the same with a test in it.

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'

import { AB_CSS } from '../../abtests/scripts'
import { AB_VERSIONS_SLOT, abVersions, versionLetter } from '../../abtests/shared'
import { useCanvasMode } from '../render/canvasMode'
import { CANVAS_CONTROL_ATTRIBUTE, useCanvasReveal } from '../render/reveal'
import type { BlockComponentProps } from '../render/types'

const ActiveVersion = createContext<string | null>(null)

const VERSION_ATTRIBUTE = 'data-ab-variant'
const HIDDEN: CSSProperties = { display: 'none' }

export function AbTestCanvas({ block, attributes, partAttributes, slots }: BlockComponentProps) {
  const root = useRef<HTMLDivElement>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const mode = useCanvasMode()
  const versions = abVersions(block, { hidden: true })
  const active = versions.some((version) => version.id === chosen) ? chosen : (versions[0]?.id ?? null)

  useCanvasReveal(root, (target) => {
    for (let el: HTMLElement | null = target; el && el !== root.current; el = el.parentElement) {
      const id = el.getAttribute(VERSION_ATTRIBUTE)
      if (id && versions.some((version) => version.id === id)) return setChosen(id)
    }
  })

  return (
    <div {...attributes} {...partAttributes[AB_VERSIONS_SLOT]} ref={root} data-ab="">
      <style href="builder-ab-test" precedence="default">
        {AB_CSS}
      </style>
      <ActiveVersion value={active}>{slots[AB_VERSIONS_SLOT]}</ActiveVersion>
      {mode === 'canvas' && versions.length > 1 ? <VersionSwitch root={root} ids={versions.map((version) => version.id)} active={active} onPick={setChosen} /> : null}
    </div>
  )
}

export function AbVariantCanvas({ block, attributes, partAttributes, slots }: BlockComponentProps) {
  const active = useContext(ActiveVersion)
  const hidden = active !== null && active !== block.id
  return (
    <div {...attributes} {...partAttributes.children} {...{ [VERSION_ATTRIBUTE]: block.id }} data-ab-i="" style={hidden ? HIDDEN : undefined}>
      {slots.children}
    </div>
  )
}

/** Inline styles only: the site's CSS is on the canvas too, and the editor's is not. */
const BAR: CSSProperties = {
  position: 'absolute',
  zIndex: 2147483000,
  display: 'flex',
  gap: 2,
  margin: 0,
  padding: 2,
  border: 0,
  minWidth: 0,
  borderRadius: 7,
  background: '#1f1f1f',
  boxShadow: '0 2px 8px rgb(0 0 0 / 0.24)',
  font: '600 12px/1 system-ui, sans-serif',
  letterSpacing: 0,
}
const LETTER: CSSProperties = {
  all: 'unset',
  boxSizing: 'border-box',
  minWidth: 24,
  height: 22,
  padding: '0 7px',
  borderRadius: 5,
  color: '#c9c9c9',
  font: 'inherit',
  lineHeight: '22px',
  textAlign: 'center',
  cursor: 'pointer',
}
const LETTER_ON: CSSProperties = { ...LETTER, background: '#fff', color: '#1f1f1f' }

type SwitchProps = { root: { current: HTMLDivElement | null }; ids: string[]; active: string | null; onPick: (id: string) => void }

/**
 * The A | B switch, in the bottom left corner of the shown version (the editor's own marks use the
 * other corners). It sits in the body, so it takes no part in the page's layout.
 */
function VersionSwitch({ root, ids, active, onPick }: SwitchProps) {
  const bar = useRef<HTMLFieldSetElement>(null)

  // After every render, and whenever something on the page moves.
  const place = useRef(() => {})
  useLayoutEffect(() => {
    place.current = () => {
      const element = bar.current
      if (!element || !root.current) return
      const box = boxAround(root.current)
      element.style.visibility = box ? 'visible' : 'hidden'
      if (!box) return
      element.style.left = `${Math.max(4, box.left + 8) + window.scrollX}px`
      element.style.top = `${Math.max(box.top + 4, box.bottom - element.offsetHeight - 8) + window.scrollY}px`
    }
    place.current()
  })
  useEffect(() => {
    let frame = 0
    const soon = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => place.current())
    }
    const observer = new ResizeObserver(soon)
    observer.observe(document.body)
    window.addEventListener('resize', soon)
    document.addEventListener('scroll', soon, { capture: true, passive: true })
    document.addEventListener('load', soon, { capture: true })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', soon)
      document.removeEventListener('scroll', soon, { capture: true })
      document.removeEventListener('load', soon, { capture: true })
    }
  }, [])

  return createPortal(
    <fieldset ref={bar} aria-label="Version on the canvas" data-ab-switch="" style={BAR} {...{ [CANVAS_CONTROL_ATTRIBUTE]: '' }}>
      {ids.map((id, i) => (
        <button key={id} type="button" aria-pressed={id === active} aria-label={`Show version ${versionLetter(i)}`} style={id === active ? LETTER_ON : LETTER} onClick={() => onPick(id)}>
          {versionLetter(i)}
        </button>
      ))}
    </fieldset>,
    document.body,
  )
}

/** The box around an element's content, also for elements without a box. */
function boxAround(element: Element): { left: number; top: number; bottom: number } | null {
  const range = document.createRange()
  range.selectNodeContents(element)
  const box = range.getBoundingClientRect()
  return box.width > 0 || box.height > 0 ? box : null
}
