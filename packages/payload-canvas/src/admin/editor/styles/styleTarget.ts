'use client'

// The part of the selected block that the Styles panel edits ("Style target"), so the canvas
// overlay can outline that part. One value store per editor, like `inlineEditing(runtime)`.

import type { Runtime } from '../runtime'
import { createValueStore, type ValueStore } from '../valueStore'

/** A part of a block (`BlockDefinition.parts` or a styled slot). Null while "This block" is the target. */
export type StyleTarget = { blockId: string; part: string } | null

const stores = new WeakMap<Runtime, ValueStore<StyleTarget>>()

export function styleTarget(runtime: Runtime): ValueStore<StyleTarget> {
  let store = stores.get(runtime)
  if (!store) {
    store = createValueStore<StyleTarget>(null)
    stores.set(runtime, store)
  }
  return store
}
