// Related documents on a page load with the visitor's access, through the real Payload Local API
// (memory database): a field only signed-in users may read never reaches an anonymous page, a
// collection the visitor may not read leaves IDs, a signed-in user (a draft preview) still gets it
// all, live saved sections still show for visitors, and a form's redirect to a page becomes the
// page's address.

import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import { buildConfig, getPayload, type Access, type CollectionConfig, type Payload } from 'payload'

import { sectionRefBlock, SECTION_REF_SLOT } from '../../blocks'
import { SAVED_SECTIONS_CONFIG_KEY } from '../../blocks/builtins/sectionRef'
import type { BlockDefinition, Layout } from '../../core'
import { memoryAdapter } from '../../plugin/memoryAdapter.test-data'
import { loadLayoutData, resolveFormRedirect } from '../server'
import type { ResolveLink } from './types'

const signedIn: Access = ({ req }) => Boolean(req.user)
const everyone: Access = () => true

const users: CollectionConfig = { slug: 'users', auth: true, access: { read: signedIn }, fields: [{ name: 'name', type: 'text' }] }
const members: CollectionConfig = {
  slug: 'members',
  access: { read: everyone },
  fields: [
    { name: 'name', type: 'text' },
    { name: 'phone', type: 'text', access: { read: ({ req }) => Boolean(req.user) } },
  ],
}
const pages: CollectionConfig = {
  slug: 'pages',
  versions: { drafts: true },
  access: { read: everyone },
  fields: [
    { name: 'title', type: 'text' },
    { name: 'slug', type: 'text' },
  ],
}
// Like the plugin's saved sections collection: only signed-in users may read it.
const sections: CollectionConfig = {
  slug: 'builder-sections',
  access: { read: signedIn },
  fields: [
    { name: 'name', type: 'text' },
    { name: 'blocks', type: 'json' },
  ],
}
// Like the form-builder plugin's forms: everyone reads, only signed-in users read `emails`.
const forms: CollectionConfig = {
  slug: 'forms',
  access: { read: everyone },
  fields: [
    { name: 'title', type: 'text' },
    { name: 'confirmationType', type: 'text' },
    {
      name: 'redirect',
      type: 'group',
      fields: [
        { name: 'type', type: 'text' },
        { name: 'reference', type: 'relationship', relationTo: ['pages'] },
        { name: 'url', type: 'text' },
      ],
    },
    { name: 'emails', type: 'array', access: { read: ({ req }) => Boolean(req.user) }, fields: [{ name: 'emailTo', type: 'text' }] },
  ],
}

const profile: BlockDefinition = {
  type: 'profile',
  label: 'Profile',
  fields: [
    { name: 'member', type: 'relationship', relationTo: 'members' },
    { name: 'owner', type: 'relationship', relationTo: 'users' },
  ],
}
const form = { type: 'form', label: 'Form', fields: [{ name: 'form', type: 'relationship', relationTo: 'forms' }], slots: { children: {} } } as BlockDefinition
const blocks = [profile, form, sectionRefBlock()]

const resolveLink: ResolveLink = (link) => {
  const doc = link.reference?.value as { slug?: unknown } | undefined
  return link.type === 'reference' && typeof doc?.slug === 'string' ? `/${doc.slug}` : link.url ?? null
}

let payload: Payload
let memberId: number | string
let ownerId: number | string
let sectionId: number | string
let formId: number | string
let draftFormId: number | string
const editor = () => ({ id: ownerId, collection: 'users' })

/** A form that redirects to `page` and still holds an old custom address. */
const formData = (page: unknown) => ({
  title: 'Contact',
  confirmationType: 'redirect',
  redirect: { type: 'reference', reference: { relationTo: 'pages', value: page }, url: '/old-address' },
  emails: [{ emailTo: 'inbox@example.test' }],
})

before(async () => {
  const config = await buildConfig({
    secret: 'test-secret-not-used-anywhere',
    telemetry: false,
    typescript: { autoGenerate: false },
    db: memoryAdapter().adapter,
    collections: [users, members, pages, sections, forms],
    custom: { [SAVED_SECTIONS_CONFIG_KEY]: { slug: 'builder-sections' } },
  })
  payload = await getPayload({ config })
  const create = (collection: string, data: Record<string, unknown>, draft = false) =>
    payload.create({ collection: collection as never, data: data as never, draft, overrideAccess: true }) as unknown as Promise<{ id: number | string }>
  ownerId = (await create('users', { email: 'owner@example.test', password: 'a-long-password', name: 'Owner' })).id
  memberId = (await create('members', { name: 'Sam', phone: '555-0100' })).id
  const thanks = await create('pages', { title: 'Thanks', slug: 'thanks', _status: 'published' })
  const unpublished = await create('pages', { title: 'Soon', slug: 'soon', _status: 'draft' }, true)
  sectionId = (await create('builder-sections', { name: 'Team', blocks: [{ id: 'p', type: 'profile', props: { member: memberId } }] })).id
  formId = (await create('forms', formData(thanks.id))).id
  draftFormId = (await create('forms', formData(unpublished.id))).id
})

const profileLayout = (): Layout => ({ version: 1, blocks: [{ id: 'a', type: 'profile', props: { member: memberId, owner: ownerId } }] })

describe('loadLayoutData with the visitor access', { concurrency: false, timeout: 60_000 }, () => {
  it('leaves out fields and documents an anonymous visitor may not read', async () => {
    const out = await loadLayoutData(profileLayout(), blocks, payload)
    const props = out.blocks[0]!.props!
    assert.equal((props.member as Record<string, unknown>).name, 'Sam')
    assert.equal('phone' in (props.member as Record<string, unknown>), false)
    // The visitor may not read users: the reference stays an ID, and the page still renders.
    assert.equal(props.owner, ownerId)
    assert.equal(JSON.stringify(out).includes('555-0100'), false)
    assert.equal(JSON.stringify(out).includes('owner@example.test'), false)
  })

  it('gives a signed-in user what that user may read', async () => {
    const out = await loadLayoutData(profileLayout(), blocks, payload, { draft: true, user: editor() })
    const props = out.blocks[0]!.props!
    assert.equal((props.member as Record<string, unknown>).phone, '555-0100')
    assert.equal((props.owner as Record<string, unknown>).name, 'Owner')
  })

  it('shows live saved sections to visitors, with the visitor access inside them', async () => {
    const page: Layout = { version: 1, blocks: [{ id: 'ref', type: 'sectionRef', props: { section: sectionId } }] }
    const out = await loadLayoutData(page, blocks, payload)
    const inner = out.blocks[0]!.slots?.[SECTION_REF_SLOT] ?? []
    assert.equal(inner.length, 1)
    const member = inner[0]!.props!.member as Record<string, unknown>
    assert.equal(member.name, 'Sam')
    assert.equal('phone' in member, false)
  })

  it('keeps a form\'s emails out and turns its redirect to a page into the page\'s address', async () => {
    const page: Layout = {
      version: 1,
      blocks: [
        { id: 'f1', type: 'form', props: { mode: 'saved', form: formId } },
        { id: 'f2', type: 'form', props: { mode: 'saved', form: draftFormId } },
      ],
    }
    const out = await loadLayoutData(page, blocks, payload, { resolveLink })
    assert.equal(JSON.stringify(out).includes('inbox@example.test'), false)
    assert.deepEqual((out.blocks[0]!.props!.form as Record<string, unknown>).redirect, { url: '/thanks' })
    // The page is not published: no redirect (the message shows), never the old address.
    assert.equal((out.blocks[1]!.props!.form as Record<string, unknown>).redirect, null)
    assert.equal(JSON.stringify(out).includes('/old-address'), false)
  })

  it('resolveFormRedirect gives a route the same address', async () => {
    const stored = (await payload.findByID({ collection: 'forms' as never, id: formId, depth: 0, overrideAccess: true })) as unknown as { redirect: unknown }
    assert.equal(await resolveFormRedirect(payload, stored.redirect, { resolveLink }), '/thanks')
    const draft = (await payload.findByID({ collection: 'forms' as never, id: draftFormId, depth: 0, overrideAccess: true })) as unknown as { redirect: unknown }
    assert.equal(await resolveFormRedirect(payload, draft.redirect, { resolveLink }), null)
    assert.equal(await resolveFormRedirect(payload, { type: 'custom', url: 'javascript:alert(1)' }), null)
    assert.equal(await resolveFormRedirect(payload, { type: 'custom', url: '/done' }), '/done')
  })
})
