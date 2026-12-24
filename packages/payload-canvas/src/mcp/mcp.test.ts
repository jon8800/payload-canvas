import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { WebsiteBuilderOptions } from '../plugin'
import type { PayloadRequest } from 'payload'
import { z } from 'zod'

import { defaultBlocks } from '../blocks'
import { createId } from '../core/ids'
import { findBlock } from '../core/tree'
import type { BlockDefinition, Layout, SectionDefinition } from '../core/types'
import type { LiveDocStore } from '../live/apply'
import { CONTENT_MODE_KEY } from '../live/contentMode'
import { LIVE_RUNTIME_KEY, type LiveRuntime } from '../live/runtime'
import { createSessionManager } from '../live/session'
import type { LiveCommitEvent, MultiplayerEvent } from '../live/types'
import { SAVED_SECTIONS_CONFIG_KEY } from '../plugin/sections'
import { TRANSFER_GUIDE, TRANSFER_SKILL } from './transferGuide'
import { builderMcpTools, sectionInsertOps, type BuilderMcpTool } from './index'
import { isRootParentId, repairRootParents } from './shared'

const blocks: BlockDefinition[] = [
  { type: 'stack', label: 'Stack', fields: [], slots: { children: {} }, ai: { description: 'A container.' } },
  {
    type: 'heading',
    label: 'Heading',
    fields: [
      { name: 'text', type: 'text', required: true },
      { name: 'level', type: 'select', options: ['1', '2'] },
    ],
    ai: { description: 'A heading.', example: { type: 'heading', props: { text: 'Hi', level: '2' } } },
  },
]

const hero: SectionDefinition = {
  id: 'hero',
  label: 'Hero',
  category: 'Heroes',
  blocks: [{ id: 'sec', type: 'stack', slots: { children: [{ id: 'title', type: 'heading', props: { text: 'Welcome' } }] } }],
}

const tools = builderMcpTools({
  blocks,
  sections: [hero],
  collections: { pages: { field: 'layout', url: (doc) => `/${String(doc.slug)}` } },
})
const tool = (name: string): BuilderMcpTool => {
  const found = tools.find((t) => t.name === name)
  if (!found) throw new Error(`No tool ${name}`)
  return found
}
const args = (name: string, value: unknown) => z.object(tool(name).parameters).safeParse(value)

/**
 * A fake request: one page document, the API-key collection, and the live runtime on the config.
 * `savedDocs` turns saved sections on: `find` on "builder-sections" returns them.
 */
function fakeRequest(layout: Layout = { version: 1, blocks: [] }, savedDocs?: Record<string, unknown>[]) {
  const runtime: LiveRuntime = { sessions: createSessionManager({ persistDebounceMs: 5 }), canUpdate: async () => true }
  let doc: Record<string, unknown> = { id: 'p1', title: 'Home', slug: 'home', _status: 'draft', updatedAt: 't0', layout }
  const calls: Record<string, unknown>[] = []
  const payload = {
    collections: {
      pages: {
        config: {
          versions: { drafts: true },
          admin: { useAsTitle: 'title', preview: (d: Record<string, unknown>) => `/preview/${String(d.slug)}` },
        },
      },
    },
    config: {
      serverURL: '',
      routes: { admin: '/admin' },
      custom: { [LIVE_RUNTIME_KEY]: runtime, ...(savedDocs ? { [SAVED_SECTIONS_CONFIG_KEY]: { slug: 'builder-sections' } } : {}) },
    },
    async find(a: Record<string, unknown>) {
      calls.push({ op: 'find', ...a })
      if (a.collection !== 'builder-sections' || !savedDocs) throw new Error(`Unexpected find on ${String(a.collection)}`)
      return { docs: structuredClone(savedDocs) }
    },
    async findByID(a: Record<string, unknown>) {
      calls.push({ op: 'findByID', ...a })
      if (a.collection === 'payload-mcp-api-keys') return { id: 7, name: 'Claude Desktop' }
      if (a.id !== 'p1') throw Object.assign(new Error('Not Found'), { status: 404 })
      return structuredClone(doc)
    },
    async update(a: Record<string, unknown>) {
      calls.push({ op: 'update', ...a })
      doc = { ...doc, ...(a.data as object), updatedAt: `t${calls.length}` }
      return structuredClone(doc)
    },
  }
  const req = {
    payload,
    user: { id: 1, email: 'ed@x.test', _mcpKey: { keyId: 7 } },
    url: 'http://site.test/api/mcp',
  } as unknown as PayloadRequest
  return { req, runtime, calls, get doc() { return doc } }
}

const json = (result: { content: { text: string }[] }) => JSON.parse(result.content[0].text) as Record<string, unknown>

describe('builderMcpTools', () => {
  it('declares every tool with collection routing', () => {
    assert.deepEqual(
      tools.map((t) => `${t.name}:${t.routing.action}`),
      [
        'listBlocks:read',
        'getBlockSchema:read',
        'listSections:read',
        'insertSection:update',
        'getLayout:read',
        'applyOperations:update',
        'validateLayout:read',
        'getPreviewUrl:read',
        'getTransferGuide:read',
        'generateImage:create',
        'uploadSvg:create',
        'listClasses:read',
        'getClass:read',
        'upsertClass:update',
        'deleteClass:delete',
        'createAbTest:update',
        'getAbTestResults:read',
        'pickAbTestWinner:update',
      ],
    )
    for (const t of tools) {
      assert.equal(t.routing.kind, 'collection')
      // The toolkit reads the target collection from this argument for the scope check.
      assert.ok('collection' in t.parameters, `${t.name} needs a collection argument`)
    }
  })

  it('validates arguments', () => {
    assert.ok(args('listBlocks', { collection: 'pages' }).success)
    assert.equal(args('listBlocks', { collection: 'users' }).success, false)
    // One builder collection: `collection` may be left out, and the default fills it in.
    const filled = args('listBlocks', {})
    assert.ok(filled.success)
    assert.equal(filled.data.collection, 'pages')
    const two = builderMcpTools({ blocks, collections: { pages: {}, posts: {} } }).find((t) => t.name === 'listBlocks')!
    assert.equal(z.object(two.parameters).safeParse({}).success, false)
    // The class tools have one possible collection.
    const classes = z.object(tool('listClasses').parameters).safeParse({})
    assert.ok(classes.success)
    assert.equal(classes.data.collection, 'builder-classes')

    const ok = args('applyOperations', {
      collection: 'pages',
      id: 'p1',
      operations: [
        { type: 'insert', block: { id: 'b_1', type: 'heading', props: { text: 'A' } }, to: { parentId: null, index: 0 } },
        { type: 'move', id: 'b_1', to: { parentId: 'x', slot: 'children', index: 2 } },
        { type: 'update', id: 'b_1', props: { text: 'B' }, className: null },
        { type: 'duplicate', id: 'b_1' },
        { type: 'remove', id: 'b_1' },
      ],
    })
    assert.ok(ok.success, ok.success ? '' : ok.error.message)
    assert.equal(args('applyOperations', { collection: 'pages', id: 'p1', operations: [] }).success, false)
    assert.equal(args('applyOperations', { collection: 'pages', id: 'p1', operations: [{ type: 'explode', id: 'x' }] }).success, false)
    assert.equal(
      args('applyOperations', { collection: 'pages', id: 'p1', operations: [{ type: 'move', id: 'x', to: { parentId: null, index: -1 } }] }).success,
      false,
    )
    assert.equal(args('insertSection', { collection: 'pages', id: 'p1' }).success, false)
  })

  it('throws without collections', () => {
    assert.throws(() => builderMcpTools({ blocks, collections: {} }), /collections/)
  })
})

describe('read tools', () => {
  it('listBlocks describes props, slots and examples', async () => {
    const { req } = fakeRequest()
    const body = json(await tool('listBlocks').handler({ collection: 'pages' }, req, {}))
    const list = body.blocks as Record<string, unknown>[]
    assert.deepEqual(list[0].slots, { children: { accepts: 'any block' } })
    assert.equal(list[1].slots, 'none (cannot have children)')
    assert.deepEqual(list[1].props, [
      { name: 'text', type: 'text', required: true },
      { name: 'level', type: 'select', options: ['1', '2'] },
    ])
    assert.ok(list[1].example)
  })

  it('getBlockSchema returns JSON Schema and refuses unknown types', async () => {
    const { req } = fakeRequest()
    const schema = json(await tool('getBlockSchema').handler({ collection: 'pages', type: 'heading' }, req, {}))
    assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema')
    const unknown = await tool('getBlockSchema').handler({ collection: 'pages', type: 'nope' }, req, {})
    assert.equal(unknown.isError, true)
  })

  it('getLayout reads the draft as the request user', async () => {
    const { req, calls } = fakeRequest({ version: 1, blocks: [{ id: 'a', type: 'heading', props: { text: 'X' } }] })
    const body = json(await tool('getLayout').handler({ collection: 'pages', id: 'p1' }, req, {}))
    assert.equal(body.title, 'Home')
    assert.equal((body.layout as Layout).blocks[0].id, 'a')
    assert.equal(calls[0].draft, true)
    assert.equal(calls[0].overrideAccess, false)
    assert.equal(calls[0].user, req.user)
    const missing = await tool('getLayout').handler({ collection: 'pages', id: 'zzz' }, req, {})
    assert.equal(missing.isError, true)
  })

  it('validateLayout checks a given layout or the saved draft', async () => {
    const { req } = fakeRequest()
    const bad = json(
      await tool('validateLayout').handler({ collection: 'pages', layout: { version: 1, blocks: [{ id: 'a', type: 'nope' }] } }, req, {}),
    )
    assert.equal(bad.valid, false)
    const draft = json(await tool('validateLayout').handler({ collection: 'pages', id: 'p1' }, req, {}))
    assert.equal(draft.valid, true)
    const missing = await tool('validateLayout').handler({ collection: 'pages' }, req, {})
    assert.equal(missing.isError, true)
  })

  it('getPreviewUrl returns absolute links', async () => {
    const { req } = fakeRequest()
    const previous = process.env.NEXT_PUBLIC_SERVER_URL
    delete process.env.NEXT_PUBLIC_SERVER_URL
    try {
      const body = json(await tool('getPreviewUrl').handler({ collection: 'pages', id: 'p1' }, req, {}))
      assert.deepEqual(
        { url: body.url, previewUrl: body.previewUrl, editorUrl: body.editorUrl },
        {
          url: 'http://site.test/home',
          previewUrl: 'http://site.test/preview/home',
          editorUrl: 'http://site.test/admin/builder/pages/p1',
        },
      )
    } finally {
      if (previous !== undefined) process.env.NEXT_PUBLIC_SERVER_URL = previous
    }
  })
})

describe('write tools', () => {
  it('applyOperations commits to the live session as the AI key, then saves a draft', async () => {
    const { req, runtime, calls } = fakeRequest({ version: 1, blocks: [{ id: 'a', type: 'heading', props: { text: 'X' } }] })
    const events: MultiplayerEvent[] = []
    const editor = await runtime.sessions.connect({
      target: { collection: 'pages', id: 'p1', field: 'layout', drafts: true },
      store: req.payload as unknown as LiveDocStore,
      clientId: 'tab-1',
      user: { id: 2, email: 'ana@x.test' },
      send: (event) => events.push(event),
    })

    const result = await tool('applyOperations').handler(
      { collection: 'pages', id: 'p1', operations: [{ type: 'update', id: 'a', props: { text: 'Y' } }, { type: 'duplicate', id: 'a' }] },
      req,
      {},
    )
    const body = json(result)
    assert.equal(body.ok, true)
    assert.equal(body.seq, 1)
    // getLayout sees the commit before the draft is saved.
    const current = json(await tool('getLayout').handler({ collection: 'pages', id: 'p1' }, req, {}))
    assert.equal(current.seq, 1)
    assert.equal(findBlock(current.layout as Layout, 'a')?.props?.text, 'Y')
    await runtime.sessions.flush('pages', 'p1')
    const update = calls.find((c) => c.op === 'update')
    assert.equal(update?.draft, true)
    assert.equal(update?.overrideAccess, false)
    assert.deepEqual(update?.context, { builderSession: true })
    const event = events.find((e): e is LiveCommitEvent => e.type === 'commit')
    assert.ok(event)
    assert.deepEqual(event.actor, { type: 'ai', id: 'mcp-key:7', label: 'Claude Desktop' })
    // The AI joined the collaborators and points at the block it changed last.
    const joined = events.find((e) => e.type === 'collaborators' && e.collaborators.some((c) => c.type === 'ai'))
    assert.ok(joined)
    const aware = events.find((e) => e.type === 'awareness')
    assert.ok(aware && aware.type === 'awareness' && aware.clientId === 'ai:mcp-key:7')
    editor.leave()
    // The duplicate (sent without newId) was given an id and broadcast as an insert.
    assert.deepEqual(event.ops.map((op) => op.type), ['update', 'insert'])
    assert.equal((body.changedIds as string[]).length, 2)
  })

  it('applyOperations adds and removes classes and summarizes the changes', async () => {
    const { req } = fakeRequest({ version: 1, blocks: [{ id: 'a', type: 'heading', props: { text: 'X' }, className: 'text-xl p-4' }, { id: 'b', type: 'heading' }] })
    const body = json(
      await tool('applyOperations').handler(
        { collection: 'pages', id: 'p1', operations: [{ type: 'update', id: 'a', addClassName: 'shadow-lg p-4', removeClassName: 'text-xl', props: { level: '2' } }] },
        req,
        {},
      ),
    )
    assert.deepEqual(body.changes, [{ op: 'update', id: 'a', type: 'heading', changed: ['className', 'props.level'], className: 'p-4 shadow-lg' }])
    // Block "b" misses its required text, but this call did not touch it: counted, not listed.
    assert.equal(body.warnings, undefined)
    assert.match(String(body.otherWarnings), /^1 warning on blocks this call did not change/)
    const layout = json(await tool('getLayout').handler({ collection: 'pages', id: 'p1' }, req, {})).layout as Layout
    assert.equal(findBlock(layout, 'a')?.className, 'p-4 shadow-lg')

    const removed = json(await tool('applyOperations').handler({ collection: 'pages', id: 'p1', operations: [{ type: 'remove', id: 'b' }, { type: 'update', id: 'a', props: { text: '' } }] }, req, {}))
    assert.deepEqual((removed.changes as Record<string, unknown>[]).map((c) => `${String(c.op)}:${String(c.id)}:${String(c.type)}`), ['remove:b:heading', 'update:a:heading'])
    // The touched block's own warning comes back.
    assert.deepEqual((removed.warnings as Record<string, unknown>[]).map((w) => [w.blockId, w.code]), [['a', 'required']])
  })

  it('warns that visibility and bindings do nothing on a normal page, but not inside list items', async () => {
    const { req } = fakeRequest({ version: 1, blocks: [{ id: 'a', type: 'heading', props: { text: 'X' } }] })
    const visibility = { conditions: [{ field: 'price', operator: 'greater_than', value: 1 }] }
    const body = json(await tool('applyOperations').handler({ collection: 'pages', id: 'p1', operations: [{ type: 'update', id: 'a', visibility }] }, req, {}))
    assert.deepEqual((body.warnings as Record<string, unknown>[]).map((w) => [w.blockId, w.code, w.path]), [['a', 'no-effect', 'blocks[0].visibility']])
    assert.match(String((body.warnings as Record<string, unknown>[])[0].message), /only applies in templates and in collection list or repeat items/)
    const checked = json(await tool('validateLayout').handler({ collection: 'pages', id: 'p1' }, req, {}))
    assert.equal(checked.valid, true)
    assert.deepEqual((checked.warnings as Record<string, unknown>[]).map((w) => w.code), ['no-effect'])
    // Inside a repeat's item slot the block has a current document: no warning.
    const listed = {
      version: 1,
      blocks: [{ id: 'r', type: 'repeat', props: { path: 'faqs' }, slots: { item: [{ id: 'i', type: 'heading', props: { text: 'Q' }, visibility, bindings: { text: 'question' } }] } }],
    }
    const inItem = json(await tool('validateLayout').handler({ collection: 'pages', layout: listed }, req, {}))
    assert.equal((inItem.warnings as Record<string, unknown>[]).filter((w) => w.code === 'no-effect').length, 0)
  })

  it('applyOperations reports a failing operation without saving', async () => {
    const { req, calls, runtime } = fakeRequest()
    const result = await tool('applyOperations').handler({ collection: 'pages', id: 'p1', operations: [{ type: 'remove', id: 'x' }] }, req, {})
    assert.equal(result.isError, true)
    assert.match(result.content[0].text, /Operation 0 \(remove\): Block "x" not found/)
    await runtime.sessions.flush('pages', 'p1')
    assert.equal(calls.filter((c) => c.op === 'update').length, 0)
  })

  it('applyOperations refuses a user without update access', async () => {
    const { req, runtime } = fakeRequest({ version: 1, blocks: [{ id: 'a', type: 'heading', props: { text: 'X' } }] })
    runtime.canUpdate = async () => false
    const result = await tool('applyOperations').handler({ collection: 'pages', id: 'p1', operations: [{ type: 'remove', id: 'a' }] }, req, {})
    assert.equal(result.isError, true)
    assert.equal(runtime.sessions.peek('pages', 'p1'), null)
  })

  it('insertSection inserts the section with new ids at the end by default', async () => {
    const { req } = fakeRequest({ version: 1, blocks: [{ id: 'a', type: 'heading', props: { text: 'X' } }] })
    const first = json(await tool('insertSection').handler({ collection: 'pages', id: 'p1', sectionId: 'hero' }, req, {}))
    const second = json(await tool('insertSection').handler({ collection: 'pages', id: 'p1', sectionId: 'hero', index: 0 }, req, {}))
    const layout = json(await tool('getLayout').handler({ collection: 'pages', id: 'p1' }, req, {})).layout as Layout
    const firstIds = first.insertedIds as string[]
    const secondIds = second.insertedIds as string[]
    assert.equal(firstIds.length, 2)
    assert.ok(![...firstIds, ...secondIds].some((id) => id === 'sec' || id === 'title'))
    assert.equal(new Set([...firstIds, ...secondIds]).size, 4)
    assert.deepEqual(
      layout.blocks.map((b) => b.id),
      [secondIds[0], 'a', firstIds[0]],
    )
    assert.equal(findBlock(layout, firstIds[1])?.props?.text, 'Welcome')

    const unknown = await tool('insertSection').handler({ collection: 'pages', id: 'p1', sectionId: 'nope' }, req, {})
    assert.equal(unknown.isError, true)
    assert.equal(first.needsContent, undefined)
  })

  it('insertSection lists the blocks whose image or form is still empty', async () => {
    const withMedia: BlockDefinition[] = [
      ...blocks,
      { type: 'image', label: 'Image', fields: [{ name: 'image', type: 'upload', relationTo: 'media' }, { name: 'alt', type: 'text' }] },
      { type: 'form', label: 'Form', fields: [{ name: 'form', type: 'relationship', relationTo: 'forms' }] },
    ]
    const section: SectionDefinition = {
      id: 'contact',
      label: 'Contact',
      blocks: [
        {
          id: 's',
          type: 'stack',
          slots: { children: [{ id: 'img', type: 'image' }, { id: 'full', type: 'image', props: { image: 4 } }, { id: 'f', type: 'form' }] },
        },
      ],
    }
    const mediaTools = builderMcpTools({ blocks: withMedia, sections: [section], collections: { pages: { field: 'layout' } } })
    const { req } = fakeRequest()
    const body = json(await mediaTools.find((t) => t.name === 'insertSection')!.handler({ collection: 'pages', id: 'p1', sectionId: 'contact' }, req, {}))
    const ids = body.insertedIds as string[]
    assert.deepEqual(body.needsContent, [
      { id: ids[1], type: 'image', prop: 'image', field: 'upload', relationTo: 'media' },
      { id: ids[3], type: 'form', prop: 'form', field: 'relationship', relationTo: 'forms' },
    ])
    assert.match(String(body.needsContentHint), /uploadMedia/)
    assert.match(String(body.needsContentHint), /findDocument/)
  })
})

describe('section variants', () => {
  const variantTools = builderMcpTools({
    blocks,
    sections: [{ ...hero, variants: [{ id: 'plain', label: 'Plain', blocks: [{ id: 'only', type: 'heading', props: { text: 'Plain hero' } }] }] }],
    collections: { pages: { field: 'layout', url: (doc) => `/${String(doc.slug)}` } },
  })
  const variantTool = (name: string) => variantTools.find((t) => t.name === name) as BuilderMcpTool
  it('listSections lists variants under their section, and insertSection inserts one by `variant`', async () => {
    const { req } = fakeRequest({ version: 1, blocks: [] })
    const listed = json(await variantTool('listSections').handler({ collection: 'pages' }, req, {})).sections as Record<string, unknown>[]
    assert.deepEqual(listed.map((s) => [s.id, s.label, s.category]), [['hero', 'Hero', 'Heroes']])
    assert.deepEqual(listed[0]?.variants, [{ id: 'plain', label: 'Plain', outline: 'heading "Plain hero"' }])
    const inserted = json(await variantTool('insertSection').handler({ collection: 'pages', id: 'p1', sectionId: 'hero', variant: 'plain' }, req, {}))
    assert.equal(inserted.section, 'hero')
    assert.equal(inserted.variant, 'plain')
    const layout = json(await variantTool('getLayout').handler({ collection: 'pages', id: 'p1' }, req, {})).layout as Layout
    assert.equal(layout.blocks[0]?.props?.text, 'Plain hero')
    // The root block remembers its section, so editors can switch it to another version.
    assert.deepEqual(layout.blocks[0]?.section, { id: 'hero', variant: 'plain' })
  })
  it('insertSection still takes the old "<section>/<variant>" id and explains an unknown variant', async () => {
    const { req } = fakeRequest({ version: 1, blocks: [] })
    const inserted = json(await variantTool('insertSection').handler({ collection: 'pages', id: 'p1', sectionId: 'hero/plain' }, req, {}))
    assert.equal(inserted.variant, 'plain')
    const wrong = await variantTool('insertSection').handler({ collection: 'pages', id: 'p1', sectionId: 'hero', variant: 'nope' }, req, {})
    assert.match(JSON.stringify(wrong), /no variant \\"nope\\"/)
  })
})

describe('motion', () => {
  const motionHero: SectionDefinition = {
    id: 'motion-hero',
    label: 'Motion hero',
    blocks: [{ id: 'm1', type: 'stack', motion: { enter: { preset: 'fade-up', trigger: 'load' } }, slots: { children: [{ id: 'm2', type: 'heading', props: { text: 'Hi' }, motion: { hover: { preset: 'lift' } } }] } }],
  }
  const motionTools = builderMcpTools({ blocks, sections: [motionHero], collections: { pages: { field: 'layout' } } })
  const motionTool = (name: string): BuilderMcpTool => motionTools.find((t) => t.name === name) as BuilderMcpTool
  const parse = (name: string, value: unknown) => z.object(motionTool(name).parameters).safeParse(value)

  it('the zod schemas keep motion on insert and update', () => {
    const parsed = parse('applyOperations', {
      collection: 'pages',
      id: 'p1',
      operations: [
        { type: 'insert', block: { id: 'b_1', type: 'heading', props: { text: 'A' }, motion: { enter: { preset: 'fade-up' } } }, to: { parentId: null, index: 0 } },
        { type: 'update', id: 'b_1', motion: { hover: { preset: 'lift' }, press: null } },
        { type: 'update', id: 'b_1', motion: null },
      ],
    })
    assert.ok(parsed.success, parsed.success ? '' : parsed.error.message)
    const ops = (parsed.data.operations as Array<Record<string, unknown>>)
    assert.deepEqual((ops[0].block as Record<string, unknown>).motion, { enter: { preset: 'fade-up' } })
    assert.deepEqual(ops[1].motion, { hover: { preset: 'lift' }, press: null })
    assert.equal(ops[2].motion, null)
  })

  it('the descriptions mention motion and the listBlocks guide lists the presets', async () => {
    assert.match(motionTool('applyOperations').description, /motion\?/)
    const { req } = fakeRequest()
    const guide = String(json(await motionTool('listBlocks').handler({ collection: 'pages' }, req, {})).guide)
    assert.match(guide, /MOTION \(animations\)/)
    for (const preset of ['fade-up', 'wipe-left', 'lift', 'shrink', 'parallax', 'float', 'bouncy']) assert.match(guide, new RegExp(preset))
    assert.match(motionTool('getBlockSchema').description, /motion/)
  })

  it('keeps the long guide out of the tool descriptions', () => {
    // The guide is in the listBlocks result once, not in every description.
    for (const t of motionTools) assert.doesNotMatch(t.description, /LAYOUT MODEL|MOTION \(animations\)/, t.name)
    assert.match(motionTool('applyOperations').description, /addClassName/)
    assert.match(motionTool('applyOperations').description, /patchLayout/)
  })

  it('applyOperations inserts and updates motion, merging per kind', async () => {
    const { req } = fakeRequest({ version: 1, blocks: [{ id: 'a', type: 'heading', props: { text: 'X' } }] })
    const run = (operations: unknown[]) => motionTool('applyOperations').handler({ collection: 'pages', id: 'p1', operations }, req, {})
    const layoutOf = async () => json(await motionTool('getLayout').handler({ collection: 'pages', id: 'p1' }, req, {})).layout as Layout
    const added = await run([{ type: 'insert', block: { id: 'b_new', type: 'heading', props: { text: 'N' }, motion: { enter: { preset: 'fade-up', stagger: 80 } } }, to: { parentId: null, index: 1 } }])
    assert.equal(json(added).ok, true)
    assert.deepEqual(findBlock(await layoutOf(), 'b_new')?.motion, { enter: { preset: 'fade-up', stagger: 80 } })

    await run([{ type: 'update', id: 'b_new', motion: { hover: { preset: 'lift' } } }])
    assert.deepEqual(findBlock(await layoutOf(), 'b_new')?.motion, { enter: { preset: 'fade-up', stagger: 80 }, hover: { preset: 'lift' } })
    await run([{ type: 'update', id: 'b_new', motion: { enter: null } }])
    assert.deepEqual(findBlock(await layoutOf(), 'b_new')?.motion, { hover: { preset: 'lift' } })
    await run([{ type: 'update', id: 'b_new', motion: null }])
    assert.equal(findBlock(await layoutOf(), 'b_new')?.motion, undefined)
  })

  it('applyOperations returns the operations error for bad motion', async () => {
    const { req } = fakeRequest({ version: 1, blocks: [{ id: 'a', type: 'heading', props: { text: 'X' } }] })
    const result = await motionTool('applyOperations').handler(
      { collection: 'pages', id: 'p1', operations: [{ type: 'update', id: 'a', motion: { enter: { preset: 'spin' } } }] },
      req,
      {},
    )
    assert.equal(result.isError, true)
    assert.match(result.content[0].text, /motion\.enter\.preset must be one of: fade, fade-up/)
  })

  it('getLayout, validateLayout and insertSection keep motion', async () => {
    const { req } = fakeRequest({ version: 1, blocks: [{ id: 'a', type: 'heading', props: { text: 'X' }, motion: { loop: { preset: 'pulse' } } }] })
    const layout = json(await motionTool('getLayout').handler({ collection: 'pages', id: 'p1' }, req, {})).layout as Layout
    assert.deepEqual(findBlock(layout, 'a')?.motion, { loop: { preset: 'pulse' } })

    const inserted = json(await motionTool('insertSection').handler({ collection: 'pages', id: 'p1', sectionId: 'motion-hero' }, req, {}))
    const [root] = inserted.inserted as Layout['blocks']
    assert.deepEqual(root.motion, { enter: { preset: 'fade-up', trigger: 'load' } })
    assert.deepEqual(root.slots?.children?.[0].motion, { hover: { preset: 'lift' } })
    const after = json(await motionTool('getLayout').handler({ collection: 'pages', id: 'p1' }, req, {})).layout as Layout
    assert.deepEqual(findBlock(after, root.id)?.motion, { enter: { preset: 'fade-up', trigger: 'load' } })

    const bad = json(
      await motionTool('validateLayout').handler(
        { collection: 'pages', layout: { version: 1, blocks: [{ id: 'a', type: 'heading', props: { text: 'X' }, motion: { enter: { preset: 'nope' } } }] } },
        req,
        {},
      ),
    )
    assert.equal(bad.valid, false)
    const good = json(await motionTool('validateLayout').handler({ collection: 'pages', id: 'p1' }, req, {}))
    assert.equal(good.valid, true)
  })

  it('getBlockSchema has the shared motion schema', async () => {
    const { req } = fakeRequest()
    const schema = json(await motionTool('getBlockSchema').handler({ collection: 'pages', type: 'heading' }, req, {})) as {
      properties: Record<string, unknown>
      $defs: Record<string, unknown>
    }
    assert.deepEqual(schema.properties.motion, { $ref: '#/$defs/%24motion' })
    assert.ok(schema.$defs.$motion)
  })
})

describe('saved sections', () => {
  const savedDocs = [
    {
      id: 12,
      name: 'Team intro',
      category: 'Team',
      blocks: [{ id: 's1', type: 'stack', slots: { children: [{ id: 's2', type: 'heading', props: { text: 'Our team' } }] } }],
    },
    { id: 13, name: 'Empty', blocks: [] },
  ]

  it('listSections lists saved sections after the built-in ones, as the request user', async () => {
    const { req, calls } = fakeRequest(undefined, savedDocs)
    const body = json(await tool('listSections').handler({ collection: 'pages' }, req, {}))
    const list = body.sections as Record<string, unknown>[]
    assert.deepEqual(
      list.map((s) => [s.id, s.label, s.saved ?? false]),
      [
        ['hero', 'Hero', false],
        ['saved:12', 'Team intro', true],
      ],
    )
    assert.match(String(list[1].outline), /heading "Our team"/)
    assert.deepEqual(body.categories, ['Heroes', 'Team'])
    const find = calls.find((c) => c.op === 'find')
    assert.equal(find?.overrideAccess, false)
    assert.equal(find?.user, req.user)

    const team = json(await tool('listSections').handler({ collection: 'pages', category: 'Team' }, req, {}))
    assert.deepEqual((team.sections as Record<string, unknown>[]).map((s) => s.id), ['saved:12'])
  })

  it('listSections without saved sections does not query', async () => {
    const { req, calls } = fakeRequest()
    const body = json(await tool('listSections').handler({ collection: 'pages' }, req, {}))
    assert.deepEqual((body.sections as Record<string, unknown>[]).map((s) => s.id), ['hero'])
    assert.equal(calls.some((c) => c.op === 'find'), false)
  })

  for (const ref of ['saved:12', '12', 'team INTRO']) {
    it(`insertSection inserts a saved section by "${ref}"`, async () => {
      const { req } = fakeRequest(undefined, savedDocs)
      const body = json(await tool('insertSection').handler({ collection: 'pages', id: 'p1', sectionId: ref }, req, {}))
      assert.equal(body.section, 'saved:12')
      const ids = body.insertedIds as string[]
      assert.equal(ids.length, 2)
      assert.ok(!ids.includes('s1') && !ids.includes('s2'))
      const layout = json(await tool('getLayout').handler({ collection: 'pages', id: 'p1' }, req, {})).layout as Layout
      assert.equal(findBlock(layout, ids[1])?.props?.text, 'Our team')
    })
  }

  it('insertSection names the known sections for an unknown id', async () => {
    const { req } = fakeRequest(undefined, savedDocs)
    const result = await tool('insertSection').handler({ collection: 'pages', id: 'p1', sectionId: 'saved:99' }, req, {})
    assert.equal(result.isError, true)
    assert.match(result.content[0].text, /Unknown section "saved:99"\. Known sections: hero, saved:12 \("Team intro"\)\./)
  })
})

describe('sectionInsertOps', () => {
  it('checks the target position', () => {
    const layout: Layout = { version: 1, blocks: [] }
    assert.equal(
      sectionInsertOps(layout, hero, { parentId: 'missing' }),
      'Parent block "missing" not found. Use parentId null for the page root, or a block id from getLayout.',
    )
    assert.equal(sectionInsertOps(layout, hero, { index: 3 }), 'Index 3 is out of range (0-0)')
    const ops = sectionInsertOps(layout, hero, {})
    assert.ok(Array.isArray(ops))
    assert.deepEqual(ops[0].type === 'insert' && ops[0].to, { parentId: null, slot: 'children', index: 0 })
  })

  it('reads "", "root" and an empty slot as the page root (models send them under strict schemas)', () => {
    const layout: Layout = { version: 1, blocks: [] }
    for (const parentId of ['', ' ', 'root', 'ROOT', 'null', 'page', ':root', '#root', 'body', '/', 'document', '.', ']', '[root]']) {
      const ops = sectionInsertOps(layout, hero, { parentId, slot: '' })
      assert.ok(Array.isArray(ops), `parentId ${JSON.stringify(parentId)}`)
      assert.deepEqual(ops[0].type === 'insert' && ops[0].to, { parentId: null, slot: 'children', index: 0 })
    }
  })

  it('reads "__PAGE_ROOT__" and other spellings of the root as the page root', () => {
    const layout: Layout = { version: 1, blocks: [] }
    for (const parentId of ['__PAGE_ROOT__', '__root__', '$root', '<root>', 'page_root', 'root_page', 'page-root', 'Page Root', 'page.root', '#page:root', 'pageRoot', 'PAGEROOT', 'document root', 'None', 'undefined', 'top-level']) {
      assert.equal(isRootParentId(parentId), true, JSON.stringify(parentId))
      const ops = sectionInsertOps(layout, hero, { parentId })
      assert.ok(Array.isArray(ops), `parentId ${JSON.stringify(parentId)}`)
    }
  })

  it('never reads a real block id as the page root', () => {
    for (const parentId of ['b_k3x9qa', 'b_root00', 'b_page12', 'sec', 'hero-1', 'root2', 'main-nav', '0']) {
      assert.equal(isRootParentId(parentId), false, parentId)
    }
    for (let i = 0; i < 500; i++) assert.equal(isRootParentId(createId()), false)
    // A layout with a block called "page" keeps it as a parent.
    const layout: Layout = { version: 1, blocks: [{ id: 'page', type: 'stack' }] }
    const ops = sectionInsertOps(layout, hero, { parentId: 'page' })
    assert.ok(Array.isArray(ops))
    assert.deepEqual(ops[0].type === 'insert' && ops[0].to.parentId, 'page')
    assert.equal(isRootParentId('page', (id) => id === 'page'), false)
  })

  it('repairRootParents fixes the parentId of insert and move operations only', () => {
    const layout: Layout = { version: 1, blocks: [{ id: 'a', type: 'stack' }] }
    const insert = { type: 'insert', block: { id: 'b_1', type: 'heading' }, to: { parentId: '__PAGE_ROOT__', index: 0 } }
    const move = { type: 'move', id: 'a', to: { parentId: 'Root', slot: 'children', index: 0 } }
    const keep = { type: 'insert', block: { id: 'b_2', type: 'heading' }, to: { parentId: 'a', index: 0 } }
    const update = { type: 'update', id: 'a', props: {} }
    const { ops, fixed } = repairRootParents(layout, [insert, move, keep, update, 'junk'])
    assert.equal(fixed, 2)
    assert.deepEqual((ops[0] as typeof insert).to, { parentId: null, index: 0 })
    assert.deepEqual((ops[1] as typeof move).to, { parentId: null, slot: 'children', index: 0 })
    assert.equal(ops[2], keep)
    assert.equal(ops[3], update)
    assert.equal(ops[4], 'junk')
    // The input is not changed.
    assert.equal(insert.to.parentId, '__PAGE_ROOT__')
  })

  it('applyOperations and insertSection accept "__PAGE_ROOT__" as the page root', async () => {
    const { req } = fakeRequest({ version: 1, blocks: [{ id: 'a', type: 'heading', props: { text: 'X' } }] })
    const applied = await tool('applyOperations').handler(
      {
        collection: 'pages',
        id: 'p1',
        operations: [{ type: 'insert', block: { id: 'b_new', type: 'heading', props: { text: 'N' } }, to: { parentId: '__PAGE_ROOT__', index: 1 } }],
      },
      req,
      {},
    )
    assert.equal(json(applied).ok, true)
    const section = await tool('insertSection').handler({ collection: 'pages', id: 'p1', sectionId: 'hero', parentId: '__PAGE_ROOT__' }, req, {})
    assert.equal(json(section).ok, true)
    const layout = json(await tool('getLayout').handler({ collection: 'pages', id: 'p1' }, req, {})).layout as Layout
    assert.equal(layout.blocks.length, 3)
    assert.equal(layout.blocks[1].id, 'b_new')
  })
})

describe('template tools', () => {
  const withTemplates = builderMcpTools({
    blocks,
    collections: { posts: { templates: true, url: (doc) => `/blog/${String(doc.slug)}` }, pages: {} },
  })
  const named = (name: string) => withTemplates.find((t) => t.name === name)

  it('adds listTemplates and getBindingSources only when a collection uses templates', () => {
    assert.ok(named('listTemplates'))
    assert.ok(named('getBindingSources'))
    assert.ok(!tools.some((t) => t.name === 'listTemplates'))
  })

  it('accepts the templates collection in the layout tools', () => {
    const parsed = z.object(named('applyOperations')!.parameters).safeParse({
      collection: 'builder-templates',
      id: '1',
      operations: [{ type: 'update', id: 'h', bindings: { text: 'title' } }],
    })
    assert.ok(parsed.success)
  })

  it('getBindingSources reads the fields the plugin stored on the config', async () => {
    const fields = [{ path: 'title', label: 'Title', type: 'text' }]
    const req = {
      payload: { config: { custom: { websiteBuilderTemplates: { collection: 'builder-templates', sources: { posts: fields } } } } },
    } as unknown as PayloadRequest
    const result = await named('getBindingSources')!.handler({ collection: 'posts' }, req, {})
    assert.deepEqual(JSON.parse(result.content[0].text).fields, fields)
  })

  it('listTemplates lists templates with their target and default flag', async () => {
    const req = {
      user: { id: 1 },
      payload: {
        config: { routes: { admin: '/admin' } },
        async find(a: Record<string, unknown>) {
          assert.equal(a.collection, 'builder-templates')
          return {
            docs: [
              { id: 5, name: 'Post template', targetCollection: 'posts', isDefault: true, _status: 'published', layout: { version: 1, blocks: [{ id: 'a', type: 'stack' }] } },
              { id: 6, name: 'Featured posts', targetCollection: 'posts', isDefault: false, priority: 2, conditions: { featured: { equals: true } } },
            ],
          }
        },
      },
    } as unknown as PayloadRequest
    const result = await named('listTemplates')!.handler({ collection: 'builder-templates' }, req, {})
    const body = JSON.parse(result.content[0].text)
    assert.deepEqual(body.templates[0], {
      id: 5,
      name: 'Post template',
      target: 'posts',
      isDefault: true,
      status: 'published',
      blocks: 1,
      editorPath: '/admin/builder/builder-templates/5',
    })
    assert.deepEqual(body.templates[1].conditions, { featured: { equals: true } })
    assert.equal(body.templates[1].priority, 2)
  })
})

/** A fake request on a site with English and German. */
function setup() {
  const ctx = fakeRequest({ version: 1, blocks: [{ id: 'h', type: 'heading', props: { text: 'Hello', level: '1' } }] })
  ;(ctx.req.payload.config as unknown as Record<string, unknown>).localization = { locales: ['en', 'de'], defaultLocale: 'en', fallback: true }
  return ctx
}

describe('builderMcpTools with locales', () => {
  const localized: BlockDefinition[] = [
    { type: 'heading', label: 'Heading', fields: [{ name: 'text', type: 'text', required: true, localized: true }, { name: 'level', type: 'text' }] },
  ]
  const i18nTools = builderMcpTools({ blocks: localized, collections: { pages: { field: 'layout' } } })
  const i18nTool = (name: string) => i18nTools.find((t) => t.name === name)!

  it('applyOperations with a locale writes that locale; getLayout returns its view and what is untranslated', async () => {
    const { req } = setup()
    const before = json(await i18nTool('getLayout').handler({ collection: 'pages', id: 'p1', locale: 'de' }, req, {}))
    assert.deepEqual(before.untranslated, { h: ['text'] })
    assert.deepEqual(before.localizedProps, { heading: ['text'] })

    const result = json(
      await i18nTool('applyOperations').handler(
        { collection: 'pages', id: 'p1', locale: 'de', operations: [{ type: 'update', id: 'h', props: { text: 'Hallo', level: '2' } }] },
        req,
        {},
      ),
    )
    assert.equal(result.ok, true)
    const de = json(await i18nTool('getLayout').handler({ collection: 'pages', id: 'p1', locale: 'de' }, req, {}))
    assert.deepEqual((de.layout as Layout).blocks[0].props, { text: 'Hallo', level: '2' })
    assert.equal(de.untranslated, undefined)
    const all = json(await i18nTool('getLayout').handler({ collection: 'pages', id: 'p1', locale: 'all' }, req, {}))
    assert.deepEqual((all.layout as Layout).blocks[0], { id: 'h', type: 'heading', props: { text: 'Hello', level: '2' }, locales: { de: { text: 'Hallo' } } })
  })

  it('refuses an unknown locale', async () => {
    const { req } = setup()
    const result = await i18nTool('applyOperations').handler(
      { collection: 'pages', id: 'p1', locale: 'fr', operations: [{ type: 'update', id: 'h', props: { text: 'Salut' } }] },
      req,
      {},
    )
    assert.equal(result.isError, true)
  })
})

describe('content mode (editor.canEditDesign)', () => {
  it('applyOperations and insertSection refuse design changes from a user without design rights', async () => {
    const { req, runtime } = fakeRequest({ version: 1, blocks: [{ id: 'a', type: 'heading', props: { text: 'X' } }] })
    ;(req.payload.config.custom as Record<string, unknown>)[CONTENT_MODE_KEY] = { canEditDesign: () => false }
    const restyle = await tool('applyOperations').handler({ collection: 'pages', id: 'p1', operations: [{ type: 'update', id: 'a', className: 'p-4' }] }, req, {})
    assert.equal(restyle.isError, true)
    assert.match(restyle.content[0].text, /only text, images and links/)
    const section = await tool('insertSection').handler({ collection: 'pages', id: 'p1', sectionId: 'hero' }, req, {})
    assert.equal(section.isError, true)
    const text = await tool('applyOperations').handler({ collection: 'pages', id: 'p1', operations: [{ type: 'update', id: 'a', props: { text: 'Y' } }] }, req, {})
    assert.notEqual(text.isError, true)
    assert.equal(runtime.sessions.peek('pages', 'p1')?.layout.blocks.length, 1)
  })
})

describe('listCollections', () => {
  it('adds data collections to the collection list, as in the plugin', async () => {
    const listTools = builderMcpTools({
      blocks: defaultBlocks(),
      collections: { pages: { field: 'layout', url: (doc) => `/${String(doc.slug)}` } },
      listCollections: ['testimonials', 'team'],
    })
    const { req } = fakeRequest()
    const listBlocks = listTools.find((t) => t.name === 'listBlocks')!
    const body = json(await listBlocks.handler({ collection: 'pages' }, req, {}))
    const list = (body.blocks as Record<string, unknown>[]).find((b) => b.type === 'collectionList')!
    const field = (list.props as Record<string, unknown>[]).find((p) => p.name === 'collection')!
    assert.deepEqual(field.options, ['pages', 'testimonials', 'team'])
  })
})

it('takes the options object of websiteBuilder as it is', () => {
  const options: WebsiteBuilderOptions = { collections: { pages: {} }, css: { entry: 'globals.css' }, classes: true, forms: true }
  const names = builderMcpTools(options).map(({ name }) => name)
  assert.ok(['listBlocks', 'listClasses', 'listForms'].every((name) => names.includes(name)))
})

describe('the transfer guide', () => {
  it('names only tools and block types that exist', () => {
    const known = new Set(['uploadMedia', ...builderMcpTools({ blocks: defaultBlocks(), sections: [], collections: { pages: {} } }).map((t) => t.name)])
    for (const [, name] of TRANSFER_GUIDE.matchAll(/\b((?:list|get|apply|validate|upload|insert)[A-Z]\w+)/g)) assert.ok(known.has(name!), name)
    const types = new Set([...defaultBlocks().map((b) => b.type), 'form'])
    const mapped = TRANSFER_GUIDE.slice(TRANSFER_GUIDE.indexOf('heading -> heading'), TRANSFER_GUIDE.indexOf('- Styles are'))
    for (const [, type] of mapped.matchAll(/-> (?:the )?([a-zA-Z]+)/g)) assert.ok(types.has(type!), type)
    assert.match(TRANSFER_SKILL, /^---\nname: transfer-page\n/)
  })
  it('comes without arguments', () => {
    const guide = builderMcpTools({ blocks: defaultBlocks(), collections: { pages: {}, posts: {} } }).find((t) => t.name === 'getTransferGuide')!
    assert.equal(guide.parameters.collection!.parse(undefined), 'pages')
  })
})
