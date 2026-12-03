import { createElement, type ComponentType, type CSSProperties, type ReactNode } from 'react'

import { editableText } from '../render/editable'
import { linkAttributes } from '../render/link'
import { withLinkComponent } from '../render/marks'
import type { BlockComponentProps } from '../render/types'
import type { IconMap } from './builtins/Icon'
import { asText, PlaceholderText } from './placeholder'

/** The icon's size until the block sets classes for its `icon` part: as tall as the text. */
const TEXT_SIZE: CSSProperties = { width: '1em', height: '1em', flexShrink: 0 }

/**
 * The button's icon (`defaultBlocks({ button: { icons } })`), or null. It takes the classes of the
 * `icon` part and is always decoration: the label names the button.
 */
function buttonIcon(icons: IconMap | undefined, block: BlockComponentProps['block'], props: BlockComponentProps['props'], partAttributes: BlockComponentProps['partAttributes']): ReactNode {
  const name = asText(props.icon)
  if (!icons || !name || !Object.hasOwn(icons, name)) return null
  const part = partAttributes.icon ?? {}
  const style = block.partClassName?.icon ? undefined : TEXT_SIZE
  // A lookup in a fixed map, not a component made during render.
  return createElement(icons[name], { ...part, style, 'aria-hidden': true, focusable: 'false' })
}

function renderButton({ block, props, className, attributes, partAttributes, mode, linkComponent }: BlockComponentProps, icons?: IconMap): ReactNode {
  const label = asText(props.label)
  if (!label && mode !== 'canvas') return null
  const content = label || <PlaceholderText>Button</PlaceholderText>
  const link = linkAttributes(props.link)
  const icon = buttonIcon(icons, block, props, partAttributes)
  // With an icon the label has its own element, so the canvas edits only the text.
  const editable = editableText(mode, 'label')
  const children = !icon ? (
    content
  ) : props.iconPosition === 'start' ? (
    <>
      {icon}
      <span {...editable}>{content}</span>
    </>
  ) : (
    <>
      <span {...editable}>{content}</span>
      {icon}
    </>
  )
  const own = icon ? {} : editable
  if (!link) {
    return (
      <span {...attributes} {...own} className={className}>
        {children}
      </span>
    )
  }
  // The site's link component (`RenderLayout`'s `linkComponent`), else a plain <a>.
  const A = linkComponent ?? 'a'
  return (
    <A {...attributes} {...own} {...link} className={className}>
      {children}
    </A>
  )
}

/** An `<a>` when the link resolves to an href, otherwise a `<span>`. Draws no icon. */
export function Button(props: BlockComponentProps) {
  return renderButton(props)
}

const byIcons = new WeakMap<IconMap, ComponentType<BlockComponentProps>>()

/**
 * The button's component with the site's icons, for the optional icon of
 * `defaultBlocks({ button: { icons } })`. `builtinComponents({ icons })` includes it as `button`.
 * One component per map, so React keeps the component type.
 */
export function buttonComponent(icons: IconMap): ComponentType<BlockComponentProps> {
  const known = byIcons.get(icons)
  if (known) return known
  function ButtonWithIcon(props: BlockComponentProps) {
    return renderButton(props, icons)
  }
  withLinkComponent(ButtonWithIcon)
  byIcons.set(icons, ButtonWithIcon)
  return ButtonWithIcon
}
