import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { blocksWithBuilderConditions, conditionFromFunction, conditionMet, readCondition, withBuilderConditions } from './conditions'

describe('conditionFromFunction', () => {
  const cases: Array<[string, unknown, unknown]> = [
    ['optional chain', (_: unknown, s: { type?: string }) => s?.type === 'custom', { field: 'type', equals: 'custom' }],
    ['dot access', (_: unknown, s: { type?: string }) => s.type === 'reference', { field: 'type', equals: 'reference' }],
    ['not equal', (_: unknown, s: { source?: string }) => s?.source !== 'manual', { field: 'source', notEquals: 'manual' }],
    ['value first', (_: unknown, s: { mode?: string }) => 'custom' === s?.mode, { field: 'mode', equals: 'custom' }],
    ['double bang', (_: unknown, s: { text?: string }) => !!s?.text, { field: 'text', truthy: true }],
    ['plain read', (_: unknown, s: { enableLink?: boolean }) => s?.enableLink, { field: 'enableLink', truthy: true }],
    ['negation', (_: unknown, s: { text?: string }) => !s?.text, { field: 'text', truthy: false }],
    ['Boolean()', (_: unknown, s: { text?: string }) => Boolean(s?.text), { field: 'text', truthy: true }],
    ['number', (_: unknown, s: { count?: number }) => s?.count === 3, { field: 'count', equals: 3 }],
    ['destructured', (_: unknown, { type }: { type?: string }) => type === 'custom', { field: 'type', equals: 'custom' }],
    // oxlint-disable-next-line func-names
    ['function with return', function (_: unknown, s: { type?: string }) { return s?.type === 'a' }, { field: 'type', equals: 'a' }],
    ['guarded', (_: unknown, s: { type?: string }) => s && s.type === 'b', { field: 'type', equals: 'b' }],
  ]
  for (const [name, fn, expected] of cases) {
    it(`reads ${name}`, () => assert.deepEqual(conditionFromFunction(fn), expected))
  }

  it('reads minified code', () => {
    // oxlint-disable-next-line no-new-func
    const fn = new Function('return (e,t)=>"reference"===t?.type')()
    assert.deepEqual(conditionFromFunction(fn), { field: 'type', equals: 'reference' })
  })

  it('returns null for conditions it cannot express', () => {
    assert.equal(conditionFromFunction((data: { a?: string }) => data.a === 'x'), null)
    assert.equal(conditionFromFunction((_: unknown, s: { a?: string; b?: string }) => s.a === 'x' && s.b === 'y'), null)
    assert.equal(conditionFromFunction((_: unknown, __: unknown, { user }: { user?: unknown }) => Boolean(user)), null)
    assert.equal(conditionFromFunction('not a function'), null)
  })
})

describe('conditionMet', () => {
  it('compares with equals, notEquals and truthy', () => {
    assert.equal(conditionMet({ field: 'type', equals: 'a' }, { type: 'a' }), true)
    assert.equal(conditionMet({ all: [{ field: 'type', equals: 'a' }, { field: 'on', truthy: true }] }, { type: 'a', on: true }), true)
    assert.equal(conditionMet({ all: [{ field: 'type', equals: 'a' }, { field: 'on', truthy: true }] }, { type: 'a' }), false)
    assert.equal(conditionMet({ field: 'type', equals: ['a', 'b'] }, { type: 'b' }), true)
    assert.equal(conditionMet({ field: 'type', notEquals: 'a' }, { type: 'a' }), false)
    assert.equal(conditionMet({ field: 'text', truthy: true }, { text: '' }), false)
    assert.equal(conditionMet({ field: 'text', truthy: false }, {}), true)
  })

  it('uses the sibling default when the sibling has no value', () => {
    const fields = [{ name: 'type', defaultValue: 'reference' }]
    assert.equal(conditionMet({ field: 'type', equals: 'reference' }, {}, fields), true)
    assert.equal(conditionMet({ field: 'type', equals: 'custom' }, { type: null }, fields), false)
  })

  it('tests a cleared sibling as it is, not as its default (as Payload does)', () => {
    const fields = [{ name: 'type', defaultValue: 'reference' }]
    assert.equal(conditionMet({ field: 'type', equals: 'reference' }, { type: null }, fields), false)
    assert.equal(conditionMet({ field: 'type', truthy: false }, { type: '' }, fields), true)
  })
})

describe('readCondition', () => {
  it('reads admin.custom.builderCondition', () => {
    assert.deepEqual(readCondition({ admin: { custom: { builderCondition: { field: 'a', equals: 1 } } } }), { field: 'a', equals: 1 })
    assert.equal(readCondition({ admin: {} }), null)
    assert.equal(readCondition(null), null)
  })
})

describe('withBuilderConditions', () => {
  it('turns nested conditions into JSON rules', () => {
    const field = {
      name: 'redirect',
      type: 'group',
      admin: { condition: (_: unknown, s: { confirmationType?: string }) => s?.confirmationType === 'redirect' },
      fields: [{ name: 'url', type: 'text', admin: { condition: (_: unknown, s: { type?: string }) => s?.type === 'custom' } }],
    }
    const out = withBuilderConditions(field)
    assert.deepEqual(readCondition(out), { field: 'confirmationType', equals: 'redirect' })
    assert.deepEqual(readCondition(out.fields[0]), { field: 'type', equals: 'custom' })
    assert.equal(readCondition(field), null)
  })

  it('keeps a rule that is there', () => {
    const field = { name: 'a', type: 'text', admin: { condition: () => true, custom: { builderCondition: { field: 'b', truthy: true } } } }
    assert.deepEqual(readCondition(withBuilderConditions(field)), { field: 'b', truthy: true })
  })

  it('returns a field with nothing to change as it is, also when it runs twice', () => {
    const plain = { name: 'seo', type: 'group', fields: [{ name: 'title', type: 'text' }] }
    assert.equal(withBuilderConditions(plain), plain)
    const odd = { name: 'odd', type: 'text', admin: { condition: (data: { a?: number }) => (data?.a ?? 0) > 2 } }
    assert.equal(withBuilderConditions(odd), odd)
    const kept = { name: 'kept', type: 'text' }
    const group = { name: 'g', type: 'group', fields: [kept, { name: 'url', type: 'text', admin: { condition: (_: unknown, s: { on?: boolean }) => s?.on } }] }
    const once = withBuilderConditions(group)
    assert.notEqual(once, group)
    assert.equal(once.fields[0], kept)
    assert.equal(withBuilderConditions(once), once)
  })
})

describe('blocksWithBuilderConditions', () => {
  it('gives block fields their rules and lists the ones it cannot read', () => {
    const blocks = [
      {
        type: 'card',
        fields: [
          { name: 'paint', type: 'select' },
          { name: 'from', type: 'text', admin: { condition: (_: unknown, sibling: { paint?: string }) => sibling?.paint === 'client' } },
          { name: 'odd', type: 'text', admin: { condition: (data: { a?: number }) => (data?.a ?? 0) > 2 } },
          { name: 'rows', type: 'blocks', blocks: [{ slug: 'row', fields: [{ name: 'x', type: 'text', admin: { condition: (_: unknown, s: { on?: boolean }) => s?.on } }] }] },
        ],
      },
      { type: 'plain' },
    ]
    const unsupported: string[] = []
    const out = blocksWithBuilderConditions(blocks, (block, field) => unsupported.push(`${block}.${field}`))
    assert.deepEqual(readCondition(out[0]!.fields![1]), { field: 'paint', equals: 'client' })
    const rows = out[0]!.fields![3] as { blocks: Array<{ fields: unknown[] }> }
    assert.deepEqual(readCondition(rows.blocks[0]!.fields[0]), { field: 'on', truthy: true })
    assert.deepEqual(unsupported, ['card.odd'])
    assert.equal(out[1], blocks[1])
    assert.equal(out[0]!.fields![0], blocks[0]!.fields![0])
    assert.equal(readCondition(blocks[0]!.fields![1]), null)
    // A second pass changes nothing: the same objects come back.
    const again = blocksWithBuilderConditions(out)
    assert.equal(again[0], out[0])
  })
})
