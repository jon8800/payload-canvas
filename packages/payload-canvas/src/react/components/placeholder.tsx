import type { CSSProperties, ReactNode } from 'react'
import type { BlockElementAttributes } from '../../core'
import { mergeStyle } from '../render/style'

// Canvas-only stand-ins for empty blocks, so they have a size and can be selected.
// Inline styles only: the site's CSS never sees them, and the site renders nothing instead.
// Colours mix `currentColor`, so they read on a light and on a dark ground.

const MUTED: CSSProperties = { opacity: 0.4 }

const BOX: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: 96,
  minWidth: 96,
  border: '1px dashed color-mix(in srgb, currentColor 35%, transparent)',
  borderRadius: 4,
  background: 'color-mix(in srgb, currentColor 6%, transparent)',
  color: 'color-mix(in srgb, currentColor 70%, transparent)',
  font: '12px/1.4 system-ui, sans-serif',
}

const TEXT_SIZE = '(?:xs|sm|base|lg|\\d?xl)'

/**
 * Each inline style of the box, and the classes that set the same thing. An inline style beats
 * every class, so the box leaves out a style when the block has such a class (at any screen size
 * or state): an empty image with `bg-muted rounded-xl hidden md:block` shows that background,
 * those corners and that display on the canvas.
 */
const SET_BY: readonly [style: keyof CSSProperties, classes: RegExp][] = [
  ['display', /^(?:hidden|block|inline|inline-block|flex|inline-flex|grid|inline-grid|contents|table|flow-root|list-item)$/],
  ['background', /^bg-/],
  ['border', /^border(?:-|$)/],
  ['borderRadius', /^rounded(?:-|$)/],
  // Text colour: a `text-` class that is not a size, an alignment or a wrap mode.
  ['color', new RegExp(`^text-(?!${TEXT_SIZE}$|left$|center$|right$|justify$|start$|end$|wrap$|nowrap$|balance$|pretty$|ellipsis$|clip$)`)],
  ['font', new RegExp(`^(?:font-|leading-|text-${TEXT_SIZE}$)`)],
  // Only a fixed height or width replaces the minimum: `h-full` in a parent without a height would be 0.
  ['minHeight', /^(?:min-h-|(?:h|size)-(?:\d|\[|px$))/],
  ['minWidth', /^(?:min-w-|(?:w|size)-(?:\d|\[|px$))/],
  ['aspectRatio', /^aspect-/],
]

/** A class without its variants and important marks: `md:hover:!bg-red-500` -> `bg-red-500`. */
function baseClass(token: string): string {
  return token.replace(/^(?:[^\s:[\]]+:)*/, '').replace(/^!|!$/g, '')
}

/** The box's inline style, plus `extra`, without the styles the block's classes set. Pure. */
export function placeholderStyle(className: string | undefined, extra?: CSSProperties): CSSProperties {
  const style: CSSProperties = { ...BOX, ...extra }
  const classes = (className ?? '').split(/\s+/).filter(Boolean).map(baseClass)
  if (classes.length === 0) return style
  for (const [key, test] of SET_BY) if (classes.some((c) => test.test(c))) delete style[key]
  return style
}

/** Muted text inside the block's real element, so the placeholder keeps the block's font size. */
export function PlaceholderText({ children }: { children: ReactNode }) {
  return (
    <span data-builder-placeholder="" style={MUTED}>
      {children}
    </span>
  )
}

/** A dashed box with a label, for media blocks without media. The block's classes win over the box's look. */
export function PlaceholderBox({
  attributes,
  className,
  label,
  style,
}: {
  attributes: BlockElementAttributes
  className?: string
  label: string
  style?: CSSProperties
}) {
  return (
    <div {...attributes} data-builder-placeholder="" className={className} style={mergeStyle(attributes.style, placeholderStyle(className, style))}>
      {label}
    </div>
  )
}

export const asText = (value: unknown): string => (typeof value === 'string' ? value : '')
