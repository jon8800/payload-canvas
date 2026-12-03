// Client-safe: the elements a container block shows as its children, the same on the canvas and on
// the site.

/**
 * Marks an element the canvas adds around blocks that render no element of their own on the site
 * (a collection list or repeat with `as: "none"`, a live saved section). It has `display: contents`.
 */
export const CONTENTS_ATTRIBUTE = 'data-builder-contents'

/**
 * The element children of `parent`, with the children of each canvas-only `display: contents`
 * box (`CONTENTS_ATTRIBUTE`) in its place. So a carousel, a rail or a stacked deck that numbers or
 * measures its children sees a collection list's items (`as: "none"`) as its own children, on the
 * canvas as on the site.
 */
export function listChildren(parent: Element): HTMLElement[] {
  const out: HTMLElement[] = []
  for (const child of parent.children) {
    if (child.hasAttribute(CONTENTS_ATTRIBUTE)) out.push(...listChildren(child))
    else out.push(child as HTMLElement)
  }
  return out
}

/** A CSS selector for `listChildren` of the element it runs on (`:scope`), for APIs that take a selector. */
export const LIST_CHILDREN_SELECTOR = `:scope > :not([${CONTENTS_ATTRIBUTE}]), :scope > [${CONTENTS_ATTRIBUTE}] > :not([${CONTENTS_ATTRIBUTE}])`
