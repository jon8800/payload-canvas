import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { builtinBlocks, defaultBlocks, extendBlock } from '../blocks'
import type { BlockDefinition } from './types'
import { uniqueBlocks } from './uniqueBlocks'

const own = (type: string): BlockDefinition => ({ type, label: 'Own', fields: [] })
const only = (list: BlockDefinition[], type: string) => list.filter((block) => block.type === type)

const types = (options?: Parameters<typeof defaultBlocks>[0]) => defaultBlocks(options).map((block) => block.type)

describe('uniqueBlocks', () => {
  it('returns a list without repeats as it is', () => {
    const list = defaultBlocks()
    assert.equal(uniqueBlocks(list), list)
  })
  it('takes the built-in with options over the one from defaultBlocks', () => {
    const list = uniqueBlocks([...defaultBlocks(), ...builtinBlocks({ embed: {}, icons: ['check'] })])
    assert.equal(new Set(list.map((block) => block.type)).size, list.length)
    assert.equal(only(list, 'embed').length, 1)
  })
  it('lets the site win, before or after the built-ins', () => {
    for (const blocks of [[own('tabs'), ...defaultBlocks()], [...defaultBlocks(), own('tabs')]]) {
      assert.deepEqual(only(uniqueBlocks(blocks), 'tabs').map((block) => block.label), ['Own'])
    }
  })
  it('keeps a changed built-in over the plain one', () => {
    const list = uniqueBlocks([...extendBlock(defaultBlocks(), 'tabs', { label: 'Changed' }), ...builtinBlocks()])
    assert.deepEqual(only(list, 'tabs').map((block) => block.label), ['Changed'])
  })
  it('keeps two blocks of the site with one type, for the plugin to refuse', () => {
    assert.equal(only(uniqueBlocks([own('card'), own('card')]), 'card').length, 2)
  })
  it('gives the same list for the same input', () => {
    const list = [...defaultBlocks(), ...builtinBlocks()]
    assert.equal(uniqueBlocks(list), uniqueBlocks(list))
  })
})

describe('defaultBlocks', () => {
  it('holds the built-ins that need no options, and icon and embed with theirs', () => {
    assert.ok(['tabs', 'tab', 'carousel', 'accordion', 'popup', 'marquee'].every((type) => types().includes(type)))
    assert.ok(!types().includes('icon') && !types().includes('embed'))
    assert.ok(types({ icons: ['check'], embed: {} }).includes('icon') && types({ icons: ['check'], embed: {} }).includes('embed'))
    assert.ok(!types({ builtins: false }).includes('tabs'))
    assert.deepEqual(types({ builtins: ['carousel'] }).filter((type) => ['tabs', 'carousel'].includes(type)), ['carousel'])
  })
  it('gives buttons the icons of the list', () => {
    const button = defaultBlocks({ icons: ['check'] }).find((block) => block.type === 'button')!
    assert.ok(button.fields.some((field) => 'name' in field && field.name === 'icon'))
  })
})
