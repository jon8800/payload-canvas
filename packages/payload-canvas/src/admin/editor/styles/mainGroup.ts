// The style group that starts open for a block type in the Styles panel. Pure.

import type { BlockDefinition } from '../../../core/types'
import type { StyleGroup } from '../../../core'

const TEXT_TYPES = new Set(['heading', 'text', 'richText', 'quote', 'button', 'list', 'listItem', 'link', 'field'])
const CONTAINER_TYPES = new Set(['stack', 'grid', 'collectionList', 'repeat'])

/** True for a block that holds other blocks: a built-in container, or any block with slots. */
export function isContainerBlock(type: string, def: Pick<BlockDefinition, 'slots'> | undefined): boolean {
  return CONTAINER_TYPES.has(type) || Object.keys(def?.slots ?? {}).length > 0
}

/** Typography for text blocks, Layout for containers, Size for media. Text wins over slots (a link holds blocks). */
export function mainGroup(type: string, def: Pick<BlockDefinition, 'slots'> | undefined): StyleGroup | null {
  if (TEXT_TYPES.has(type)) return 'typography'
  if (isContainerBlock(type, def)) return 'layout'
  if (type === 'image' || type === 'video') return 'size'
  return null
}
