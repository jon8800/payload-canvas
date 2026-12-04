import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { BlockDefinition, Layout, SectionDefinition } from '../../../core/types'
import { pickerItems, shownActive, stepActive } from './picker'

const blocks: BlockDefinition[] = [
  { type: 'heading', label: 'Heading', fields: [], category: 'Content' },
  { type: 'stack', label: 'Stack', fields: [], category: 'Layout', slots: { children: {} } },
  { type: 'button', label: 'Button', fields: [], category: 'Interactive' },
  {
    type: 'link',
    label: 'Link',
    fields: [],
    category: 'Interactive',
    slots: { children: { disallow: ['link', 'button'] } },
  },
]

const layout: Layout = { version: 1, blocks: [{ id: 'l', type: 'link' }] }

const sections: SectionDefinition[] = [
  { id: 'hero', label: 'Hero', category: 'Heroes', blocks: [{ id: 'h1', type: 'heading' }] },
  { id: 'cta', label: 'Call to action', blocks: [{ id: 's1', type: 'stack', slots: { children: [{ id: 'b1', type: 'button' }] } }] },
  { id: 'saved:3', label: 'Team intro', blocks: [{ id: 'h2', type: 'heading' }], savedId: 3 },
]

describe('pickerItems', () => {
  it('lists blocks by category, then sections with saved ones first', () => {
    const items = pickerItems({ blocks, sections, layout, parentId: null, slot: 'children', query: '' })
    assert.deepEqual(
      items.map((i) => i.id),
      ['block:stack', 'block:heading', 'block:button', 'block:link', 'section:saved:3', 'section:hero', 'section:cta'],
    )
    assert.equal(items.find((i) => i.id === 'section:saved:3')?.hint, 'Saved')
  })

  it('leaves out what the slot refuses, also deep inside a section', () => {
    const items = pickerItems({ blocks, sections, layout, parentId: 'l', slot: 'children', query: '' })
    assert.deepEqual(
      items.map((i) => i.id),
      ['block:stack', 'block:heading', 'section:saved:3', 'section:hero'],
    )
  })

  it('filters by the search text', () => {
    const items = pickerItems({ blocks, sections, layout, parentId: null, slot: 'children', query: 'he' })
    assert.deepEqual(items.map((i) => i.id), ['block:heading', 'section:hero'])
    // Names that start with the text come before other matches.
    const ranked = pickerItems({
      blocks: [{ type: 'stack', label: 'Stack', fields: [], category: 'Layout', ai: { description: 'Holds a heading' } }, ...blocks],
      sections: [],
      layout,
      parentId: null,
      slot: 'children',
      query: 'head',
    })
    assert.deepEqual(ranked.map((i) => i.id).slice(0, 2), ['block:heading', 'block:stack'])
    const saved = pickerItems({ blocks, sections, layout, parentId: null, slot: 'children', query: 'saved' })
    assert.deepEqual(saved.map((i) => i.id), ['section:saved:3'])
  })

  it('offers nothing in a full slot, and only sections that fit in the room left', () => {
    const limited: BlockDefinition[] = [...blocks, { type: 'pair', label: 'Pair', fields: [], slots: { children: { allow: ['heading'], max: 2 } } }]
    const twoHeadings: SectionDefinition = {
      id: 'two',
      label: 'Two headings',
      blocks: [
        { id: 'x1', type: 'heading' },
        { id: 'x2', type: 'heading' },
      ],
    }
    const all = [...sections, twoHeadings]
    const oneIn: Layout = { version: 1, blocks: [{ id: 'p', type: 'pair', slots: { children: [{ id: 'p1', type: 'heading' }] } }] }
    const items = pickerItems({ blocks: limited, sections: all, layout: oneIn, parentId: 'p', slot: 'children', query: '' })
    assert.deepEqual(items.map((i) => i.id), ['block:heading', 'section:saved:3', 'section:hero'])
    const empty: Layout = { version: 1, blocks: [{ id: 'p', type: 'pair' }] }
    const roomy = pickerItems({ blocks: limited, sections: all, layout: empty, parentId: 'p', slot: 'children', query: '' })
    assert.ok(roomy.some((i) => i.id === 'section:two'))
    const fullLayout: Layout = {
      version: 1,
      blocks: [{ id: 'p', type: 'pair', slots: { children: [{ id: 'p1', type: 'heading' }, { id: 'p2', type: 'heading' }] } }],
    }
    assert.deepEqual(pickerItems({ blocks: limited, sections: all, layout: fullLayout, parentId: 'p', slot: 'children', query: '' }), [])
  })
})

describe('pickerItems and section variants', () => {
  const withVariants: SectionDefinition = {
    id: 'hero',
    label: 'Hero',
    category: 'Heroes',
    blocks: [{ id: 'h1', type: 'heading' }],
    variants: [{ id: 'big', label: 'Big', blocks: [{ id: 'h2', type: 'heading' }] }],
  }
  it('offers one item per section that inserts its own version, stamped, and finds it by a variant name', () => {
    const items = pickerItems({ blocks, sections: [withVariants], layout, parentId: null, slot: 'children', query: '' }).filter((i) => i.kind === 'section')
    assert.equal(items.length, 1)
    const [item] = items
    assert.ok(item?.kind === 'section')
    assert.equal(item.hint, 'Heroes · 2 versions')
    assert.deepEqual(item.section.blocks, [{ id: 'h1', type: 'heading', section: { id: 'hero' } }])
    const found = pickerItems({ blocks, sections: [withVariants], layout, parentId: null, slot: 'children', query: 'big' })
    assert.deepEqual(found.map((i) => i.id), ['section:hero'])
  })
})

describe('pickerItems and a slot new block', () => {
  const withSlides: BlockDefinition[] = [
    ...blocks,
    {
      type: 'carousel',
      label: 'Carousel',
      fields: [],
      slots: { slides: { itemLabel: 'Slide', newBlock: { type: 'stack', label: 'Slide', className: 'basis-full' } } },
    },
  ]
  const carousel: Layout = { version: 1, blocks: [{ id: 'c', type: 'carousel' }] }
  it('lists the slot new block first, named by the slot', () => {
    const items = pickerItems({ blocks: withSlides, sections: [], layout: carousel, parentId: 'c', slot: 'slides', query: '' })
    const [first] = items
    assert.ok(first?.kind === 'block')
    assert.equal(first.label, 'Slide')
    assert.equal(first.hint, 'Stack')
    assert.deepEqual(first.template, { type: 'stack', label: 'Slide', className: 'basis-full' })
    assert.ok(items.some((i) => i.id === 'block:stack'))
  })
  it('finds it by its name and leaves it out elsewhere', () => {
    assert.equal(pickerItems({ blocks: withSlides, sections: [], layout: carousel, parentId: 'c', slot: 'slides', query: 'slide' })[0]?.label, 'Slide')
    assert.ok(!pickerItems({ blocks: withSlides, sections: [], layout: carousel, parentId: null, slot: 'children', query: '' }).some((i) => i.label === 'Slide'))
  })
})

describe('the highlighted row', () => {
  it('starts with none, so Enter adds nothing by accident', () => {
    assert.equal(shownActive(-1, 5), -1)
    assert.equal(shownActive(0, 0), -1)
  })

  it('stays inside the list when it gets shorter', () => {
    assert.equal(shownActive(4, 2), 1)
    assert.equal(shownActive(1, 5), 1)
  })

  it('arrow keys go from none to the first or the last row, then wrap', () => {
    assert.equal(stepActive(-1, 1, 5), 0)
    assert.equal(stepActive(-1, -1, 5), 4)
    assert.equal(stepActive(4, 1, 5), 0)
    assert.equal(stepActive(0, -1, 5), 4)
    assert.equal(stepActive(2, 1, 5), 3)
    assert.equal(stepActive(-1, 1, 0), -1)
  })
})
