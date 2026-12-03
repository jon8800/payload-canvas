import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { CollectionConfig, Config } from 'payload'

import type { BlockDefinition } from '../core/types'
import { formBlocks } from '../forms/pageForms'
import { websiteBuilder } from './index'

const pages: CollectionConfig = { slug: 'pages', fields: [{ name: 'title', type: 'text' }] }
const forms: CollectionConfig = {
  slug: 'forms',
  fields: [
    { name: 'title', type: 'text' },
    { name: 'fields', type: 'blocks', blocks: [{ slug: 'text', fields: [{ name: 'name', type: 'text' }] }] },
  ],
}

const build = (blocks: BlockDefinition[]) =>
  websiteBuilder({ collections: { pages: {} }, css: { entry: 'globals.css' }, forms: true, blocks })({ collections: [pages, forms], secret: 'x' } as Config)

describe('a site block with the type form', () => {
  it('stops with a message that explains the clash with the Form block', () => {
    const own: BlockDefinition = { type: 'form', label: 'My form', fields: [{ name: 'form', type: 'text' }] }
    assert.throws(() => build([...formBlocks(), own]), /formBlocks\(\) takes this type.*Use a saved form/s)
  })

  it('accepts the Form block alone', () => {
    assert.doesNotThrow(() => build(formBlocks()))
  })
})
