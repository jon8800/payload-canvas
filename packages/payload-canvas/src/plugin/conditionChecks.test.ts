import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { CollectionConfig, Config, Field } from 'payload'

import { readCondition } from '../core/conditions'
import type { BlockDefinition, Layout } from '../core/types'
import { builderConfigOf } from '../live/document'
import { checkLayout } from './hook'
import { websiteBuilder } from './index'

// A link whose URL is required, and shows only for a custom link: a simple `admin.condition`
// function, which the inspector reads as a JSON rule. The server must follow the same rule.
const showWhenCustom = (_: unknown, siblings: { type?: string }) => siblings?.type === 'custom'
const card: BlockDefinition = {
  type: 'card',
  label: 'Card',
  fields: [
    { name: 'type', type: 'select', options: ['reference', 'custom'], defaultValue: 'reference' },
    { name: 'url', type: 'text', required: true, admin: { condition: showWhenCustom } },
    // A field with its own validate and hook, and a condition: the conversion copies it.
    {
      name: 'code',
      type: 'text',
      admin: { condition: showWhenCustom },
      validate: (value: unknown) => (value === 'bad' ? 'The code is wrong' : true),
      hooks: { beforeChange: [({ value }: { value?: unknown }) => (typeof value === 'string' ? value.trim() : value)] },
    } as Field,
  ],
}

const pages: CollectionConfig = { slug: 'pages', versions: { drafts: true }, fields: [{ name: 'title', type: 'text' }] }
const config = websiteBuilder({
  collections: { pages: {} },
  css: { entry: 'does-not-exist.css' },
  blocks: [card],
  savedSections: false,
  theme: false,
  references: false,
  classes: false,
  comments: false,
})({ collections: [pages], secret: 'x' } as Config) as Config
const blocks = builderConfigOf({ config })?.blocks ?? []
const pagesConfig = config.collections?.find((c) => c.slug === 'pages') as CollectionConfig
const layoutOf = (props: Record<string, unknown>): Layout => ({ version: 1, blocks: [{ id: 'a', type: 'card', props }] })
const requiredPaths = (errors: { code?: string; path: string }[]) => errors.filter((e) => e.code === 'required').map((e) => e.path)

/** Runs the collection's beforeChange hooks as a publish of the document. */
async function publish(props: Record<string, unknown>): Promise<Record<string, unknown>> {
  const req = { payload: { logger: { info() {}, warn() {}, error() {} } }, t: (s: string) => s, user: null }
  let data: Record<string, unknown> = { layout: layoutOf(props), _status: 'published' }
  for (const hook of pagesConfig.hooks?.beforeChange ?? []) {
    data = await (hook as unknown as (args: unknown) => Promise<Record<string, unknown>>)({
      collection: pagesConfig,
      context: {},
      data,
      operation: 'update',
      originalDoc: { id: 'p1', _status: 'draft' },
      req,
    })
  }
  return data
}

const rejectsWith = (pattern: RegExp) => (error: Error & { data?: unknown }) => {
  assert.match(JSON.stringify(error.data ?? error.message), pattern)
  return true
}

describe('block fields with a simple admin.condition function, on the server', () => {
  it('the block list the plugin checks against carries the JSON rule', () => {
    const url = blocks.find((b) => b.type === 'card')?.fields.find((f) => 'name' in f && f.name === 'url')
    assert.deepEqual(readCondition(url), { field: 'type', equals: 'custom' })
  })

  it('checkLayout: a hidden required field is not required, a shown one is', async () => {
    const hidden = await checkLayout(layoutOf({ type: 'reference' }), { blocks, publishing: true })
    assert.deepEqual(requiredPaths(hidden.blocking), [])
    const shown = await checkLayout(layoutOf({ type: 'custom' }), { blocks, publishing: true })
    assert.deepEqual(requiredPaths(shown.blocking), ['blocks[0].props.url'])
  })

  it('the save hook publishes while the field is hidden, and refuses while it shows and is empty', async () => {
    const saved = await publish({ type: 'reference' })
    assert.equal((saved.layout as Layout).blocks[0].props?.type, 'reference')
    await assert.rejects(publish({ type: 'custom' }), rejectsWith(/url/i))
  })

  it('still runs the validate and hooks of a converted field', async () => {
    await assert.rejects(publish({ type: 'custom', url: '/a', code: 'bad' }), rejectsWith(/Code: the code is wrong/))
    const saved = await publish({ type: 'custom', url: '/a', code: '  ok  ' })
    assert.equal((saved.layout as Layout).blocks[0].props?.code, 'ok')
  })
})
