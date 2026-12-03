// The field blocks of `@payloadcms/plugin-form-builder` as its `fields` export types them: each is a
// block or a function that makes one (`payment` and `upload` are functions). The helpers that add
// settings to a field block (`withFormConditions`, `withFormFieldSettings`) take both types, so a
// site needs no cast. Client-safe.

import type { Block, Field } from 'payload'

/** A block with what the helpers read. */
export type FormFieldBlockLike = { slug: string; fields: Field[] }

/** A field block of the form-builder plugin that is a function (`payment`, `upload`). */
export type FormFieldBlockFactory = (...args: never[]) => Block

/** A field block as `fields` from `@payloadcms/plugin-form-builder` types it. */
export type FormFieldBlockInput = FormFieldBlockLike | FormFieldBlockFactory

/**
 * The block itself. A function (`payment`, `upload`) is refused with a clear message: call it
 * first, for example `fields.upload(['media'])`.
 */
export function plainFieldBlock<T extends FormFieldBlockLike>(block: T | FormFieldBlockFactory, helper: string): T {
  if (typeof block === 'function') {
    throw new TypeError(`${helper}: this field block is a function in the form-builder plugin (payment, upload). Call it first, then pass the block it returns.`)
  }
  return block
}
