'use client'

import { FieldLabel, useConfig } from '@payloadcms/ui'
import { useEffect, useState, type KeyboardEvent, type MouseEvent } from 'react'

import { NumberField } from './CheckedInputs'

type Props = {
  readonly label: string
  readonly description?: string
  readonly path: string
  readonly value: unknown
  /** The picture the point belongs to: the sibling upload's value (an id or a loaded document). */
  readonly picture: unknown
  /** The upload collection of that picture. */
  readonly collection: string
  /** `{ x, y }` in percent, or `undefined` to clear it. */
  readonly onChange: (value: { x: number; y: number } | undefined) => void
}

const percent = (value: unknown, key: 'x' | 'y'): number | undefined => {
  const n = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined
}

const clamp = (n: number) => Math.round(Math.min(100, Math.max(0, n)))

/** The picture's URL: from a loaded document, or fetched by id (small size first). */
function usePictureUrl(picture: unknown, collection: string): string | null {
  const { config } = useConfig()
  const loaded = typeof picture === 'object' && picture !== null ? (picture as Record<string, unknown>) : null
  const id = loaded ? loaded.id : picture
  const [url, setUrl] = useState<{ id: unknown; url: string | null }>({ id: null, url: null })
  useEffect(() => {
    if (loaded || (typeof id !== 'string' && typeof id !== 'number')) return
    const controller = new AbortController()
    fetch(`${config.serverURL}${config.routes.api}/${collection}/${id}?depth=0`, { credentials: 'include', signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((doc: Record<string, unknown> | null) => setUrl({ id, url: pictureUrl(doc) }))
      .catch(() => {})
    return () => controller.abort()
  }, [collection, config.routes.api, config.serverURL, id, loaded])
  if (loaded) return pictureUrl(loaded)
  return url.id === id ? url.url : null
}

/** A small copy when Payload made one with the picture's shape, else the original. */
function pictureUrl(doc: Record<string, unknown> | null): string | null {
  if (!doc) return null
  const thumb = (doc.sizes as Record<string, { url?: unknown }> | undefined)?.thumbnail?.url
  if (typeof doc.thumbnailURL === 'string') return doc.thumbnailURL
  if (typeof thumb === 'string') return thumb
  return typeof doc.url === 'string' ? doc.url : null
}

/**
 * The focal point of one placement: a click on the picture sets it, the arrow keys move it, and
 * two number inputs show it. Clear returns to the picture's own focal point.
 */
export function FocalField({ label, description, path, value, picture, collection, onChange }: Props) {
  const x = percent(value, 'x')
  const y = percent(value, 'y')
  const set = x !== undefined && y !== undefined
  const url = usePictureUrl(picture, collection)

  const pick = (event: MouseEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    onChange({ x: clamp(((event.clientX - box.left) / box.width) * 100), y: clamp(((event.clientY - box.top) / box.height) * 100) })
  }
  const nudge = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = event.shiftKey ? 10 : 1
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key]
    if (!move) return
    event.preventDefault()
    onChange({ x: clamp((x ?? 50) + move[0]), y: clamp((y ?? 50) + move[1]) })
  }
  const setOne = (key: 'x' | 'y', n: number | null) => {
    const next = { x: x ?? 50, y: y ?? 50, [key]: n ?? 50 }
    onChange({ x: clamp(next.x), y: clamp(next.y) })
  }

  return (
    <div className="builder-field-focal">
      <FieldLabel label={label} path={path} />
      {description && <p className="builder-field-group__description">{description}</p>}
      {url ? (
        <button
          type="button"
          className="builder-field-focal__picture"
          aria-label={set ? `Focal point at ${x}% across, ${y}% down. Click to move it; arrow keys nudge it.` : 'Click where the subject is.'}
          onClick={pick}
          onKeyDown={nudge}
        >
          <img src={url} alt="" draggable={false} />
          {set && <span className="builder-field-focal__mark" style={{ left: `${x}%`, top: `${y}%` }} aria-hidden="true" />}
        </button>
      ) : (
        <p className="builder-field-group__description">{picture ? 'Loading the picture…' : 'Pick a picture first, or type the point below.'}</p>
      )}
      <div className="builder-field-point__inputs">
        <NumberField label="Across (%)" limits={{ min: 0, max: 100, required: false }} onChange={(n) => setOne('x', n)} path={`${path}.x`} required={false} value={x} />
        <NumberField label="Down (%)" limits={{ min: 0, max: 100, required: false }} onChange={(n) => setOne('y', n)} path={`${path}.y`} required={false} value={y} />
      </div>
      {set && (
        <button type="button" className="builder-field-focal__clear" onClick={() => onChange(undefined)}>
          Use the picture's own focal point
        </button>
      )}
    </div>
  )
}
