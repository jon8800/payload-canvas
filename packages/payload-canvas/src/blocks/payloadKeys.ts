// A module of its own: forms in the browser read this name, and must not load the block converter.

/**
 * `admin.custom.builderBlockKey` on a top-level field of a Payload block: the field stores the
 * block's `className` (a text field) or `partClassName` (a json field). `fromPayloadBlocks` leaves
 * the field out of the props and records it in `payload.classKeys`, so a Payload blocks field keeps
 * the block's classes and the editor offers its Styles tab. Hide the field in Payload's admin.
 */
export const BLOCK_KEY_MARKER = 'builderBlockKey'
