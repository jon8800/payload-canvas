// Client entry: `payload-canvas/blocks/client`. For the site's own client components. It holds only
// small pure helpers and no block definition, so it adds almost nothing to the browser's JavaScript.
// `payload-canvas/blocks` has the same helpers, but a client file that imports from it ships every
// block definition (labels, field options, AI notes) to each visitor. A test checks this entry.

export { filterHref, type FilterLinkTarget, type FilterQuery } from './filterLink'
export { CONTENTS_ATTRIBUTE, LIST_CHILDREN_SELECTOR, listChildren } from '../../react/render/listChildren'
export { countSlotItems, isUnwrappedList } from '../../core/slotItems'
export { BUILDER_CSS_CLASS } from '../../css/marker'
export { mergeStyle } from '../../react/render/style'
