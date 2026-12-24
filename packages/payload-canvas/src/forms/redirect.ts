// Where the browser goes after a form is sent with the "Redirect" confirmation. The form-builder
// plugin stores the redirect group as `{ type: 'reference', reference: { relationTo, value } }`
// (a document of `redirectRelationships`) or `{ type: 'custom', url }`, and without
// `redirectRelationships` as `{ url }` only. The server turns a "reference" into the document's
// address before a form reaches the browser (`loadLayoutData`, `resolveFormRedirect`), so the
// renderer always gets `{ url }`. Pure, client-safe.

import { isPlainObject } from '../core/plainObject'

/** The document a redirect of type "reference" goes to. `value` is the loaded document or still its id. */
export type FormRedirectReference = { relationTo: string; value: unknown }

/** Gives a redirect's document its address, or null when it has none. */
export type ResolveFormRedirect = (reference: FormRedirectReference) => string | null | undefined

/** True when the text holds a control character. Browsers drop tabs and line breaks inside an address, so `/\t/host` would become `//host`. */
function hasControlCharacter(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

/**
 * A redirect address the browser may follow: a path on this site (`/thanks`, not `//host` or
 * `/\host`) or an `http:` / `https:` address. Anything else (`javascript:`, `data:`, a relative
 * path) gives null.
 */
export function safeRedirectUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const url = value.trim()
  if (!url || hasControlCharacter(url)) return null
  if (url.startsWith('/')) return url[1] === '/' || url[1] === '\\' ? null : url
  return /^https?:\/\/[^/\\]/i.test(url) ? url : null
}

/** The document of a redirect group of type "reference", or null. */
export function formRedirectReference(redirect: unknown): FormRedirectReference | null {
  if (!isPlainObject(redirect) || redirect.type !== 'reference') return null
  const reference = redirect.reference
  if (!isPlainObject(reference) || typeof reference.relationTo !== 'string' || reference.value === null || reference.value === undefined) return null
  return { relationTo: reference.relationTo, value: reference.value }
}

/**
 * The address a form's redirect group goes to, checked with `safeRedirectUrl`:
 * - type "reference": the document's address from `resolve`. Never the stored `url`: the plugin
 *   keeps an old custom address there after the type changes. Without `resolve`: null.
 * - otherwise ("custom", or no type): the stored `url`.
 * Null when there is no address the browser may follow.
 */
export function formRedirectUrl(redirect: unknown, resolve?: ResolveFormRedirect): string | null {
  if (!isPlainObject(redirect)) return null
  if (redirect.type === 'reference') {
    const reference = formRedirectReference(redirect)
    return reference && resolve ? safeRedirectUrl(resolve(reference)) : null
  }
  return safeRedirectUrl(redirect.url)
}

/** A redirect group as the browser gets it: `{ url }` with the checked address, or null. */
export function publicFormRedirect(redirect: unknown, resolve?: ResolveFormRedirect): { url: string } | null {
  const url = formRedirectUrl(redirect, resolve)
  return url ? { url } : null
}
