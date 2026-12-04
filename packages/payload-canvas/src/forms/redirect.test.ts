import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { Layout } from '../core/types'
import { formRedirectReferences, publicFormDoc, withPublicForms } from './pageSync'
import { formRedirectReference, formRedirectUrl, publicFormRedirect, safeRedirectUrl } from './redirect'

/** `/<slug>` of a loaded document, else null. */
function resolve(reference: { relationTo: string; value: unknown }): string | null {
  const doc = reference.value as { slug?: unknown } | null
  return typeof doc === 'object' && typeof doc?.slug === 'string' ? `/${doc.slug}` : null
}

/** A redirect to page `value` that still holds an old custom address. */
const ref = (value: unknown) => ({ type: 'reference', reference: { relationTo: 'pages', value }, url: '/old' })

test('safeRedirectUrl allows only a path on this site or an http(s) address', () => {
  assert.equal(safeRedirectUrl('/thanks'), '/thanks')
  assert.equal(safeRedirectUrl('  /thanks?from=form#top '), '/thanks?from=form#top')
  assert.equal(safeRedirectUrl('https://example.com/done'), 'https://example.com/done')
  assert.equal(safeRedirectUrl('HTTP://example.com'), 'HTTP://example.com')
  for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,hi', '//evil.example', '/\\evil.example', '/\t/evil.example', 'thanks', 'https://', 'https:///evil', 'mailto:a@example.com', '', '   ', null, undefined, 5, {}]) {
    assert.equal(safeRedirectUrl(bad), null, String(bad))
  }
})

test('formRedirectUrl resolves a reference and never falls back to the stored url', () => {
  const page = { id: 4, slug: 'thanks' }
  const reference = { type: 'reference', reference: { relationTo: 'pages', value: page }, url: '/old' }
  assert.equal(formRedirectUrl(reference, resolve), '/thanks')
  // Unresolved (still an id, deleted, unpublished): no redirect.
  assert.equal(formRedirectUrl({ ...reference, reference: { relationTo: 'pages', value: 4 } }, resolve), null)
  assert.equal(formRedirectUrl(reference), null)
  assert.equal(formRedirectUrl({ type: 'reference', url: '/old' }, resolve), null)
  // A custom address is kept; a plain `{ url }` (no redirectRelationships) too.
  assert.equal(formRedirectUrl({ type: 'custom', url: '/contact/sent', reference: { relationTo: 'pages', value: page } }, resolve), '/contact/sent')
  assert.equal(formRedirectUrl({ url: 'https://example.com/ok' }), 'https://example.com/ok')
  // Unsafe addresses are refused, also from a resolver.
  assert.equal(formRedirectUrl({ type: 'custom', url: 'javascript:alert(1)' }), null)
  assert.equal(formRedirectUrl(reference, () => 'javascript:alert(1)'), null)
  assert.equal(formRedirectUrl(null), null)
  assert.deepEqual(publicFormRedirect(reference, resolve), { url: '/thanks' })
  assert.equal(publicFormRedirect({ type: 'custom', url: '' }), null)
})

test('formRedirectReference reads only type "reference" with a document', () => {
  assert.deepEqual(formRedirectReference({ type: 'reference', reference: { relationTo: 'pages', value: 3 } }), { relationTo: 'pages', value: 3 })
  assert.equal(formRedirectReference({ type: 'custom', reference: { relationTo: 'pages', value: 3 } }), null)
  assert.equal(formRedirectReference({ type: 'reference', reference: { relationTo: 'pages', value: null } }), null)
  assert.equal(formRedirectReference({ type: 'reference', reference: 3 }), null)
})

test('publicFormDoc drops a reference redirect it cannot resolve, and the old url with it', () => {
  const doc = { id: 1, confirmationType: 'redirect', redirect: { type: 'reference', reference: { relationTo: 'pages', value: 4 }, url: '/old' } }
  assert.equal(publicFormDoc(doc).redirect, null)
  assert.deepEqual(publicFormDoc(doc, () => '/thanks').redirect, { url: '/thanks' })
  assert.equal(publicFormDoc({ id: 1, redirect: { type: 'custom', url: 'javascript:alert(1)' } }).redirect, null)
})

test('withPublicForms gives saved and "Build here" Form blocks one redirect shape', () => {
  const layout: Layout = {
    version: 1,
    blocks: [
      { id: 'saved', type: 'form', props: { mode: 'saved', form: { id: 1, confirmationType: 'redirect', redirect: ref(4) } } },
      {
        id: 'box',
        type: 'stack',
        slots: { children: [{ id: 'built', type: 'form', props: { mode: 'build', confirmationType: 'redirect', redirect: ref(5) } }] },
      },
      { id: 'custom', type: 'form', props: { mode: 'build', redirect: { type: 'custom', url: '/sent' } } },
      { id: 'unsafe', type: 'form', props: { mode: 'build', redirect: { type: 'custom', url: 'javascript:alert(1)' } } },
    ],
  }
  assert.deepEqual(
    formRedirectReferences(layout).map((r) => r.value),
    [4, 5],
  )
  const addresses = new Map<unknown, string>([[4, '/thanks']])
  const out = withPublicForms(layout, [], (reference) => addresses.get(reference.value) ?? null)
  assert.deepEqual((out.blocks[0]!.props!.form as Record<string, unknown>).redirect, { url: '/thanks' })
  assert.equal(out.blocks[1]!.slots!.children![0]!.props!.redirect, null)
  assert.deepEqual(out.blocks[2]!.props!.redirect, { url: '/sent' })
  assert.equal(out.blocks[3]!.props!.redirect, null)
  assert.equal(JSON.stringify(out).includes('/old'), false)
})
