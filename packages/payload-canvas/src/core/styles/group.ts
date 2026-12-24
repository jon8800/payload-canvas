// "On parent hover": a block's `group-hover:` classes react to the block around it that has the
// class `group`. Pure.
import type { Block } from '../types'

const GROUP = 'group'

const tokens = (className: string | null | undefined) => (className ?? '').split(/\s+/).filter(Boolean)

/** True when the block has the class `group`: hovering it changes `group-hover:` classes inside. */
export const isHoverGroup = (className: string | null | undefined): boolean => tokens(className).includes(GROUP)

/** The classes with or without `group`. */
export function withHoverGroup(className: string | null | undefined, on: boolean): string {
  const rest = tokens(className).filter((c) => c !== GROUP)
  return (on ? [GROUP, ...rest] : rest).join(' ')
}

const usesGroup = (block: Block): boolean =>
  [block.className, ...Object.values(block.partClassName ?? {})].some((value) => /(?:^|[\s:])group-hover:/.test(value ?? '')) ||
  Object.values(block.slots ?? {}).some((list) => list.some(usesGroup))

/**
 * The class changes that make `chosen` the block that `blockId` listens to. `around`: the blocks
 * around it, outermost first. Another block between them stops being a group, unless something
 * else inside still needs it.
 */
export function hoverGroupChanges(around: readonly Block[], blockId: string, chosen: string): { id: string; className: string }[] {
  return around.flatMap((block) => {
    const on = isHoverGroup(block.className)
    if (block.id === chosen) return on ? [] : [{ id: block.id, className: withHoverGroup(block.className, true) }]
    if (!on) return []
    const others = Object.values(block.slots ?? {}).some((list) => list.some((child) => usesGroup(without(child, blockId))))
    return others ? [] : [{ id: block.id, className: withHoverGroup(block.className, false) }]
  })
}

/** The block without the classes of the block `id` inside it. */
function without(block: Block, id: string): Block {
  if (block.id === id) return { ...block, className: undefined, partClassName: undefined }
  if (!block.slots) return block
  return { ...block, slots: Object.fromEntries(Object.entries(block.slots).map(([name, list]) => [name, list.map((child) => without(child, id))])) }
}

/** Any class that makes changes glide instead of jump. */
export const isSmooth = (className: string | null | undefined): boolean => tokens(className).some((c) => /^transition(?:-(?!none)|$)/.test(c))

const SMOOTH = ['transition', 'duration-200', 'ease-out']

/** Adds or removes the classes for a smooth change on hover. */
export function withSmooth(className: string, on: boolean): string {
  const rest = tokens(className).filter((c) => !/^transition(?:-|$)/.test(c) && !/^(?:duration|ease)-/.test(c))
  return (on ? [...rest, ...SMOOTH] : rest).join(' ')
}
