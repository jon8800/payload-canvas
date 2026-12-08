import type { CSSProperties } from 'react'

import { RUNWAY_CSS, RUNWAY_LENGTHS, RUNWAY_TOP } from '../../../blocks/client/runway'
import { MOTION_ATTR, parseMotionAttribute } from '../../../core/motion'
import { MotionRuntime } from '../../motion/MotionRuntime'
import type { BlockComponentProps } from '../../render/types'
import { mergeStyle } from '../../render/style'

/** The runway's progress when the block sets none of its own: while it is pinned. */
const PINNED = { preset: 'contain' } as const

/**
 * The sticky runway: a tall block whose `children` part sticks to the top of the window. It always
 * reports its scroll progress (`motion.progress`, else "contain" on `--scroll-progress`), and on the
 * site it starts the motion runtime itself, so a page with a runway and no other motion still gets
 * its progress.
 */
export function Runway({ block, props, className, attributes, partAttributes, slots, mode }: BlockComponentProps) {
  const length = typeof props.length === 'string' && (RUNWAY_LENGTHS as readonly string[]).includes(props.length) ? props.length : '200vh'
  const top = typeof props.top === 'string' && RUNWAY_TOP.test(props.top.trim()) ? props.top.trim() : undefined
  const style = { '--runway-length': length, ...(top ? { '--runway-top': top } : {}) } as CSSProperties
  // The stored motion, with the runway's own progress when it has none.
  const motion = parseMotionAttribute(attributes[MOTION_ATTR]) ?? block.motion ?? {}
  const withProgress = motion.progress ? motion : { ...motion, progress: PINNED }
  const pin = partAttributes.children ?? {}
  return (
    <div {...attributes} {...{ [MOTION_ATTR]: JSON.stringify(withProgress) }} data-runway="" className={className} style={mergeStyle(attributes.style, style)}>
      <style href="builder-runway" precedence="default">
        {RUNWAY_CSS}
      </style>
      <div {...pin} data-runway-pin="">
        {slots.children}
      </div>
      {mode === 'site' && <MotionRuntime />}
    </div>
  )
}
