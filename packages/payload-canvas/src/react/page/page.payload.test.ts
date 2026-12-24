// `loadPage` and `BuilderPage` through the real Payload Local API (memory database) and the plugin.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { isValidElement, type ReactElement } from 'react'
import { buildConfig, getPayload, type CollectionConfig, type Payload } from 'payload'

import { defaultBlocks } from '../../blocks'
import { websiteBuilder } from '../../plugin'
import { memoryAdapter } from '../../plugin/memoryAdapter.test-data'
import type { RenderLayoutProps, ResolvedLink } from '../render/types'
import { BuilderPage, loadPage } from '../server'

const users: CollectionConfig = { slug: 'users', auth: true, fields: [] }
const page = (slug: string, read: NonNullable<CollectionConfig['access']>['read']): CollectionConfig => ({
  slug,
  access: { read },
  versions: { drafts: true },
  fields: [
    { name: 'title', type: 'text' },
    { name: 'slug', type: 'text' },
  ],
})

const folder = fs.mkdtempSync(path.join(import.meta.dirname, '../../../node_modules/.builder-page-')) // Tailwind resolves from here
const entry = path.join(folder, 'globals.css')
fs.writeFileSync(entry, '@import "tailwindcss";')
after(() => fs.rmSync(folder, { recursive: true, force: true }))

let payload: Payload
let homeId: string | number

before(async () => {
  payload = await getPayload({
    key: 'builder-page',
    config: buildConfig({
      secret: 'test',
      db: memoryAdapter().adapter,
      collections: [users, page('pages', () => true), page('private', ({ req }) => Boolean(req.user))],
      telemetry: false,
      typescript: { autoGenerate: false },
      plugins: [
        websiteBuilder({
          collections: { pages: { url: (doc) => `/site/${String(doc.slug)}` }, private: {} },
          // The rich text block needs an editor in the config.
          blocks: defaultBlocks({ builtins: ['tabs'], linkCollections: ['pages'] }).filter((block) => block.type !== 'richText'),
          css: { entry },
          theme: false,
        }),
      ],
    }),
  } as never)
  const create = (collection: string, data: Record<string, unknown>) => payload.create({ collection: collection as never, data: data as never, overrideAccess: true })
  const home = await create('pages', { slug: 'home', title: 'Home', _status: 'published', layout: { version: 1, blocks: [] } })
  homeId = home.id
  await create('pages', { slug: 'draft', title: 'Never published', _status: 'draft' })
  await create('private', { slug: 'staff', title: 'Staff', _status: 'published' })
  const link = { type: 'reference', reference: { relationTo: 'pages', value: homeId } }
  await create('pages', { slug: 'about', _status: 'published', layout: { version: 1, blocks: [{ id: 'b', type: 'button', props: { label: 'Home', link }, className: 'p-4' }] } })
})

describe('loadPage', () => {
  it('gives a visitor the published page only', async () => {
    assert.equal((await loadPage(payload, { collection: 'pages', slug: 'home' }))?.id, homeId)
    assert.equal(await loadPage(payload, { collection: 'pages', slug: 'draft' }), null)
    assert.equal(await loadPage(payload, { collection: 'pages', slug: 'nope' }), null)
  })
  it('respects the read access of the collection', async () => {
    assert.equal(await loadPage(payload, { collection: 'private', slug: 'staff' }), null)
  })
})

describe('BuilderPage', () => {
  const render = async (slug: string, extra: Record<string, unknown> = {}) => {
    const doc = await loadPage(payload, { collection: 'pages', slug })
    const node = await BuilderPage({ payload, collection: 'pages', doc: doc!, ...extra })
    return isValidElement(node) ? (node as ReactElement<RenderLayoutProps>).props : node
  }
  it('loads the layout with the plugin’s blocks, links by the url option, and one stylesheet file', async () => {
    const props = (await render('about')) as RenderLayoutProps
    const reference = (props.layout.blocks[0]!.props!.link as ResolvedLink).reference
    assert.equal((reference!.value as { slug: string }).slug, 'home', 'the linked page is loaded')
    assert.equal(props.resolveLink!(props.layout.blocks[0]!.props!.link as ResolvedLink), '/site/home')
    assert.ok(props.blocks!.some((block) => block.type === 'tabs'))
    assert.ok(props.cssHref?.endsWith('.css') || props.css?.includes('p-4'), 'has its CSS')
  })
  it('shows its children for a page without blocks', async () => {
    assert.equal(await render('home', { children: 'Empty' }), 'Empty')
  })
  it('names a collection the builder does not have', async () => {
    await assert.rejects(async () => BuilderPage({ payload, collection: 'users', doc: {} }), /"users" is not a builder collection/)
  })
})
