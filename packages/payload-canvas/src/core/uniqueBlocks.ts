// Block lists with a type twice. `defaultBlocks()` holds every built-in block, so a site that adds
// `builtinBlocks()` as well, or a block of its own with a built-in's type, lists that type twice.
// Pure and client-safe.

import type { BlockDefinition } from './types'

/** Definitions made by the package. A changed copy (`extendBlock`) is the site's own. */
const packageBlocks = new WeakSet<BlockDefinition>()

export function markPackageBlocks(blocks: BlockDefinition[]): BlockDefinition[] {
  for (const block of blocks) packageBlocks.add(block)
  return blocks
}

const results = new WeakMap<readonly BlockDefinition[], BlockDefinition[]>()

/**
 * The list with each built-in type once: the site's own block wins over the package's, and of two
 * of the package's the later one wins (it has the options of `builtinBlocks({ … })`). Two blocks of
 * the site with one type both stay: the plugin refuses them. The same list object for the same
 * input, and the input itself when nothing is listed twice.
 */
export function uniqueBlocks(blocks: BlockDefinition[]): BlockDefinition[] {
  const known = results.get(blocks)
  if (known) return known
  const own = new Set(blocks.filter((block) => !packageBlocks.has(block)).map((block) => block.type))
  const last = new Map(blocks.map((block, i) => [block.type, i]))
  const kept = blocks.filter((block, i) => (packageBlocks.has(block) ? !own.has(block.type) && last.get(block.type) === i : true))
  const result = kept.length === blocks.length ? blocks : kept
  results.set(blocks, result)
  return result
}
