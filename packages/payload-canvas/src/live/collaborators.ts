// Who else is in a document: a colour and a name per person, and what their editor tells the others.

import type { Awareness } from './types'

/**
 * 10 distinct colors with no blue, cyan, indigo or violet: the editor's own selection frame uses
 * Payload's blue accent (about 200°), so collaborator colors stay away from 180–265°. Each is
 * dark enough for white text (contrast 4.5:1 or more) and visible on light and dark canvases.
 */
export const COLLABORATOR_COLORS = [
  '#dc2626', // red
  '#c2410c', // orange
  '#a16207', // amber
  '#4d7c0f', // lime
  '#15803d', // green
  '#9333ea', // purple
  '#a21caf', // fuchsia
  '#be185d', // pink
  '#57534e', // stone
  '#3f3f46', // zinc
] as const

/** A stable color per user id (FNV-1a hash). */
export function collaboratorColor(userId: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < userId.length; i++) {
    hash ^= userId.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return COLLABORATOR_COLORS[(hash >>> 0) % COLLABORATOR_COLORS.length]
}

/** Display name of a person: `name`, then the local part of `email`, then "Someone". */
export function collaboratorName(user: unknown): string {
  const u = (user ?? {}) as { name?: unknown; email?: unknown }
  if (typeof u.name === 'string' && u.name.trim()) return u.name.trim()
  if (typeof u.email === 'string' && u.email) return u.email.split('@')[0] || u.email
  return 'Someone'
}

const MAX_ID = 200

function nullableId(value: unknown): string | null {
  return typeof value === 'string' && value.length <= MAX_ID ? value : null
}

function unit(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Keeps only the known awareness keys with the right types, so the relay never forwards junk. */
export function sanitizeAwareness(value: unknown): Awareness | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const c = v.cursor as Record<string, unknown> | null | undefined
  const x = unit(c?.x)
  const y = unit(c?.y)
  const width = unit(v.canvasWidth)
  const locale = typeof v.locale === 'string' && /^[\w-]{1,20}$/.test(v.locale) ? v.locale : null
  const field = typeof v.field === 'string' && /^[\w.-]{1,200}$/.test(v.field) ? v.field : null
  return {
    selectedId: nullableId(v.selectedId),
    hoveredId: nullableId(v.hoveredId),
    cursor: c && typeof c === 'object' && x !== null && y !== null ? { blockId: nullableId(c.blockId), x, y } : null,
    canvasWidth: width !== null && width > 0 ? Math.round(width) : null,
    ...(locale ? { locale } : {}),
    ...(field ? { field } : {}),
  }
}
