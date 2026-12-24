import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { walkBlocks } from '../../core/tree'
import type { Block, BindingField, BlockDefinition, Layout } from '../../core/types'
import { brokenBindingIds, hasBrokenBinding, hasListBlock, sameTree, searchLayers, topSectionsCollapsed, visibleRows } from './outlineRows'

const blocks: BlockDefinition[] = [
  { type: 'page', label: 'Page', fields: [], slots: { children: {} } },
  { type: 'stack', label: 'Stack', fields: [], slots: { children: {} } },
  { type: 'carousel', label: 'Carousel', fields: [], slots: { slides: { itemLabel: 'Slide' } } },
  { type: 'heading', label: 'Heading', fields: [] },
  { type: 'text', label: 'Text', fields: [] },
  { type: 'collectionList', label: 'Collection list', fields: [], slots: { item: {} } },
]
const labelOf = (type: string) => blocks.find((b) => b.type === type)?.label ?? type

const heading = (id: string, text: string): Block => ({ id, type: 'heading', props: { text } })

// page > [hero (stack: h1, t1), services (stack: h2, carousel (slides: s1, s2)), contact (stack: h3)]
const wrapped: Layout = {
  version: 1,
  blocks: [
    {
      id: 'page',
      type: 'page',
      slots: {
        children: [
          { id: 'hero', type: 'stack', label: 'Hero', slots: { children: [heading('h1', 'Welcome to Bear'), { id: 't1', type: 'text', props: { text: 'We make films' } }] } },
          {
            id: 'services',
            type: 'stack',
            label: 'Services',
            slots: { children: [heading('h2', 'What we do'), { id: 'carousel', type: 'carousel', slots: { slides: [heading('s1', 'Video'), heading('s2', 'Web design')] } }] },
          },
          { id: 'contact', type: 'stack', label: 'Contact', slots: { children: [heading('h3', 'Say hello')] } },
        ],
      },
    },
  ],
}

const ids = (rows: { block: Block }[]) => rows.map((r) => r.block.id)

describe('searchLayers', () => {
  it('shows matching blocks and their ancestors, open, and nothing else', () => {
    const search = searchLayers(blocks, wrapped, 'web', labelOf)
    assert.deepEqual([...(search?.matches ?? [])], ['s2'])
    const rows = visibleRows(blocks, wrapped, new Set(), search)
    assert.deepEqual(ids(rows), ['page', 'services', 'carousel', 's2'])
    assert.deepEqual(
      rows.map((r) => r.dim),
      [true, true, true, false],
    )
    assert.ok(rows.slice(0, 3).every((r) => r.open))
  })

  it('opens collapsed ancestors of a match', () => {
    const search = searchLayers(blocks, wrapped, 'say hello', labelOf)
    assert.deepEqual(ids(visibleRows(blocks, wrapped, new Set(['page', 'contact']), search)), ['page', 'contact', 'h3'])
  })

  it('matches names, type labels, text and item names, without case, every word', () => {
    assert.deepEqual([...searchLayers(blocks, wrapped, 'SERVICES', labelOf)!.matches], ['services'])
    assert.deepEqual([...searchLayers(blocks, wrapped, 'carousel', labelOf)!.matches], ['carousel'])
    assert.deepEqual([...searchLayers(blocks, wrapped, 'slide 2', labelOf)!.matches], ['s2'])
    assert.deepEqual([...searchLayers(blocks, wrapped, 'heading bear', labelOf)!.matches], ['h1'])
  })

  it('keeps a matching container closed when nothing inside it matches', () => {
    const rows = visibleRows(blocks, wrapped, new Set(), searchLayers(blocks, wrapped, 'contact', labelOf))
    assert.deepEqual(ids(rows), ['page', 'contact'])
    assert.equal(rows[1]?.open, false)
  })

  it('is no search for an empty query, and no rows when nothing matches', () => {
    assert.equal(searchLayers(blocks, wrapped, '   ', labelOf), null)
    assert.deepEqual(ids(visibleRows(blocks, wrapped, new Set(), searchLayers(blocks, wrapped, 'zebra', labelOf))), [])
  })
})

describe('topSectionsCollapsed', () => {
  it('keeps a single page wrapper open and closes its sections', () => {
    const collapsed = topSectionsCollapsed(wrapped)
    assert.deepEqual([...collapsed].toSorted(), ['carousel', 'contact', 'hero', 'services'])
    assert.deepEqual(ids(visibleRows(blocks, wrapped, collapsed)), ['page', 'hero', 'services', 'contact'])
  })

  it('closes every root block when there are several', () => {
    const flat: Layout = { version: 1, blocks: wrapped.blocks[0]!.slots!.children! }
    const collapsed = topSectionsCollapsed(flat)
    assert.deepEqual(ids(visibleRows(blocks, flat, collapsed)), ['hero', 'services', 'contact'])
  })

  it('closes nothing more than needed for a single root without children', () => {
    assert.deepEqual([...topSectionsCollapsed({ version: 1, blocks: [heading('only', 'Hi')] })], [])
  })
})

describe('brokenBindingIds', () => {
  const sources: Record<string, BindingField[]> = { posts: [{ path: 'title', label: 'Title', type: 'text' }] }
  const bound: Layout = {
    version: 1,
    blocks: [
      { id: 'a', type: 'heading', bindings: { text: 'title' } },
      { id: 'b', type: 'heading', bindings: { text: 'missing' } },
      { id: 'c', type: 'heading', visibility: { conditions: [{ field: 'missing', operator: 'is_set' }] } },
      { id: 'd', type: 'heading' },
    ],
  }
  /** The full check for every block, as before the shortcut. */
  const fullScan = (layout: Layout, target: string | null) => {
    const out = new Set<string>()
    walkBlocks(layout, (block) => {
      if (hasBrokenBinding(layout, block, sources, target)) out.add(block.id)
    })
    return out
  }

  it('skips the field checks on a page without lists, with the same result', () => {
    assert.equal(hasListBlock(bound), false)
    assert.deepEqual([...brokenBindingIds(bound, sources, null)], ['a', 'b'])
    assert.deepEqual(brokenBindingIds(bound, sources, null), fullScan(bound, null))
  })

  it('checks the fields of a template target', () => {
    assert.deepEqual([...brokenBindingIds(bound, sources, 'posts')], ['b', 'c'])
    assert.deepEqual(brokenBindingIds(bound, sources, 'posts'), fullScan(bound, 'posts'))
  })

  it('checks the fields when the page holds a list', () => {
    const withList: Layout = { version: 1, blocks: [...bound.blocks, { id: 'list', type: 'collectionList', props: { collection: 'posts' } }] }
    assert.equal(hasListBlock(withList), true)
    assert.deepEqual(brokenBindingIds(withList, sources, null), fullScan(withList, null))
  })
})

const text = (id: string, value: string): Block => ({ id, type: 'text', props: { text: value } })
const stack = (id: string, children: Block[], extra: Partial<Block> = {}): Block => ({ id, type: 'stack', ...extra, slots: { children } })

describe('visibleRows text', () => {
  it('an unnamed container that repeats its parent, or has no text, shows what it holds', () => {
    const layout: Layout = {
      version: 1,
      blocks: [
        stack('work', [
          stack('intro', [heading('h', 'Selected work'), text('t', 'A few recent sites')]),
          stack('cards', [stack('c1', [heading('h1', 'Linden Bakery')]), stack('c2', [heading('h2', 'Riverside Arts')]), stack('c3', [heading('h3', 'Hale')])]),
          stack('empty', []),
        ]),
      ],
    }
    const rows = visibleRows(blocks, layout, new Set())
    const byId = Object.fromEntries(rows.map((r) => [r.block.id, r.text]))
    // The heading belongs to the closest container; the ones around it show what they hold.
    assert.equal(byId.work, '3 × Stack')
    assert.equal(byId.intro, 'Selected work')
    assert.equal(byId.cards, '3 × Stack')
    assert.equal(byId.c1, 'Linden Bakery')
    assert.equal(byId.c2, 'Riverside Arts')
    assert.equal(byId.empty, 'Empty')
    // A heading row keeps its own text.
    assert.equal(byId.h, 'Selected work')
  })

  it('a container that repeats its parent’s text shows its contents', () => {
    // An image first: the card keeps the heading, the stack inside it repeats it.
    const layout: Layout = { version: 1, blocks: [stack('card', [{ id: 'i', type: 'heading', props: { text: '' } }, stack('inner', [heading('h', 'Fast pages'), text('t', 'Server-rendered')])])] }
    const byId = Object.fromEntries(visibleRows(blocks, layout, new Set()).map((r) => [r.block.id, r.text]))
    assert.equal(byId.card, 'Fast pages')
    assert.equal(byId.inner, 'Heading, Text')
  })

  it('repeated blocks count, long contents end in +N, and a named container shows no hint', () => {
    const layout: Layout = {
      version: 1,
      blocks: [
        stack('row', [stack('a', [], { label: 'Card' }), stack('b', [], { label: 'Card' }), stack('c', [], { label: 'Card' })]),
        stack('mixed', [heading('h1', ''), text('t1', ''), stack('s', []), text('t2', ''), text('t3', '')]),
        stack('named', [], { label: 'Footer' }),
      ],
    }
    const byId = Object.fromEntries(visibleRows(blocks, layout, new Set()).map((r) => [r.block.id, r.text]))
    assert.equal(byId.row, '3 × Card')
    assert.equal(byId.mixed, 'Heading, Text, Stack +2')
    assert.equal(byId.named, '')
  })
})

const treeOf = (content: string, childIds = ['a', 'b']): Block[] => [{ id: 'root', type: 'stack', slots: { children: childIds.map((id) => ({ id, type: 'text', props: { text: content } })) } }]

describe('sameTree', () => {
  it('ignores content and sees a moved, added or removed block', () => {
    assert.equal(sameTree(treeOf('x'), treeOf('y')), true)
    assert.equal(sameTree(treeOf('x'), treeOf('x', ['b', 'a'])), false)
    assert.equal(sameTree(treeOf('x'), treeOf('x', ['a', 'b', 'c'])), false)
    assert.equal(sameTree(treeOf('x'), treeOf('x', ['a'])), false)
  })
})
