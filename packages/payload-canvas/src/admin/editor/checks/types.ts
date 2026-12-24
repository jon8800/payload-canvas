// Page checks: what they find and how a fix works. See run.ts for the list of checks.

import type { Layout, Operation } from '../../../core/types'
import type { SuggestKind } from '../../../ai/suggest'

export type CheckGroup = 'read' | 'search' | 'links' | 'phone' | 'speed'

export const GROUP_LABELS: Record<CheckGroup, string> = {
  read: 'Easy to read and use',
  search: 'Search and sharing',
  links: 'Links',
  phone: 'On phones',
  speed: 'Speed',
}

/**
 * How a problem is fixed:
 * - `ops`: operations on the layout, made from the layout as it is when the fix runs (null: the
 *   problem is gone already). All of them together are one undo step.
 * - `text`: a short text is missing. With the AI assistant it is written with one click; `value`
 *   is a start without it, which the person can change. `save` stores it. `image`: the picture
 *   the text describes. `decorative`: the picture needs no text.
 */
export type CheckFix =
  | { kind: 'ops'; label: string; ops: (layout: Layout) => Operation[] | null }
  /** Saves something outside the layout (the page's settings) without asking for a text. */
  | { kind: 'save'; label: string; save: () => Promise<boolean> }
  | {
      kind: 'text'
      label: string
      field: string
      suggest: SuggestKind
      context: string
      value: string
      multiline?: boolean
      /** True when `value` is good as it is (made from the page's own text): "Fix all" uses it without AI. */
      ready?: boolean
      image?: HTMLImageElement
      save: (text: string) => Promise<boolean> | boolean
      decorative?: () => boolean
    }

export type PageCheck = {
  /** The same problem has the same id in every run. */
  id: string
  group: CheckGroup
  /** `problem`: someone cannot read or use the page, or a link is broken. `tip`: it would be better. */
  level: 'problem' | 'tip'
  title: string
  detail: string
  blockId: string | null
  fix: CheckFix | null
  /** Opens where the person fixes it by hand. Null: selecting the block is enough. */
  open?: 'settings' | null
}
