import { createElement, type ComponentType, type CSSProperties, type SVGProps } from 'react'
import type { BlockComponentProps } from '../../render/types'
import { mergeStyle } from '../../render/style'
import { isDoc } from '../Image'
import { asText, PlaceholderText } from '../placeholder'

/** An icon component of the site's set. It gets `className`, the ARIA attributes and the canvas attributes. */
export type IconComponent = ComponentType<SVGProps<SVGSVGElement>>

/**
 * The site's icons by name: the same names as `builtinBlocks({ icons })`. Check both lists with
 * `satisfies IconMap<(typeof ICON_NAMES)[number]>`.
 */
export type IconMap<Name extends string = string> = Record<Name, IconComponent>

const byMap = new WeakMap<IconMap, ComponentType<BlockComponentProps>>()

/**
 * An icon from the media library in the text colour: the SVG file is a mask over a box of that
 * colour. An `<svg>` box, so size and display classes work as on an icon of the set. The file must
 * come from the site's own address, or from one that sends CORS headers (masks need them).
 */
function ownIconStyle(url: string): CSSProperties {
  const mask = `url("${url.replace(/["\\\n]/g, encodeURIComponent)}") center / contain no-repeat`
  return { backgroundColor: 'currentColor', mask, WebkitMask: mask, forcedColorAdjust: 'preserve-parent-color' }
}

/**
 * The `icon` block's component for an icon map. One component per map, so React keeps the
 * component type. Decorative (`aria-hidden`) unless the block has a label.
 */
export function iconComponent(icons: IconMap): ComponentType<BlockComponentProps> {
  const known = byMap.get(icons)
  if (known) return known
  function Icon({ props, className, attributes, mode }: BlockComponentProps) {
    const name = asText(props.name)
    const label = asText(props.label).trim()
    const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true, focusable: 'false' as const }
    if (isDoc(props.image)) {
      const { width, height, url } = props.image as { width?: unknown; height?: unknown; url: string }
      const box = typeof width === 'number' && typeof height === 'number' ? `0 0 ${width} ${height}` : undefined
      return <svg {...attributes} {...a11y} viewBox={box} className={className} style={mergeStyle(attributes.style, ownIconStyle(url))} />
    }
    const glyph = name && Object.hasOwn(icons, name) ? icons[name] : undefined
    if (!glyph) {
      if (mode !== 'canvas') return null
      return (
        <span {...attributes} className={className}>
          <PlaceholderText>{name ? `Icon "${name}" is not in the icon set` : 'Icon'}</PlaceholderText>
        </span>
      )
    }
    // A lookup in a fixed map, not a component made during render.
    return createElement(glyph, { ...attributes, ...a11y, className })
  }
  byMap.set(icons, Icon)
  return Icon
}
