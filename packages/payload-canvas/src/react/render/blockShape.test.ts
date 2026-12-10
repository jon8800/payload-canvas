import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Block, Layout } from '../../core'
import { countSlotItems } from '../../core/slotItems'
import { defaultBlocks } from '../../blocks'
import { builtinComponents } from '../components/builtins'
import { blockShape } from './blockShape'
import { readsBlockShape, withBlockShape } from './marks'
import { RenderLayout } from './RenderLayout'
import type { BlockComponentProps } from './types'

const profile = (id: number) => ({ id, name: `Model ${id}`, bio: { root: { children: [{ text: 'A long bio' }] } }, photos: [{ url: '/a.jpg', sizes: {} }] })

const carousel: Block = {
  id: 'c',
  type: 'carousel',
  props: { label: 'Similar', arrows: true },
  className: 'flex flex-col gap-4',
  partClassName: { viewport: 'overflow-hidden' },
  bindings: { label: 'title' },
  slots: {
    slides: [
      { id: 'h', type: 'heading', props: { text: 'Heading text' }, className: 'text-lg', hidden: true },
      {
        id: 'l',
        type: 'collectionList',
        props: { collection: 'models', as: 'none', limit: 8, $items: [profile(1), profile(2), profile(3)] },
        className: 'grid',
        slots: { item: [{ id: 'n', type: 'text', bindings: { text: 'name' }, className: 'font-display' }] },
      },
    ],
  },
}

describe('blockShape', () => {
  it('keeps the outline of the inner blocks and leaves out their text, classes and documents', () => {
    const shape = blockShape(carousel)
    assert.deepEqual(shape, {
      id: 'c',
      type: 'carousel',
      props: carousel.props,
      partClassName: { viewport: 'overflow-hidden' },
      slots: {
        slides: [
          { id: 'h', type: 'heading', hidden: true },
          { id: 'l', type: 'collectionList', props: { as: 'none', $items: [{ id: 1 }, { id: 2 }, { id: 3 }] }, slots: { item: [{ id: 'n', type: 'text' }] } },
        ],
      },
    })
    // The block's own props are the same object, so React sends them once.
    assert.equal(shape.props, carousel.props)
  })

  it('counts the same items as the stored block', () => {
    for (const includeHidden of [false, true]) {
      assert.equal(countSlotItems(blockShape(carousel).slots?.slides, { includeHidden }), countSlotItems(carousel.slots?.slides, { includeHidden }))
    }
  })
})

describe('RenderLayout and withBlockShape', () => {
  const seen: Block[] = []
  function Probe({ block, slots }: BlockComponentProps) {
    seen.push(block)
    return createElement('div', null, slots.children)
  }
  // A mark stays on the function, so the unmarked test uses a function of its own.
  function Unmarked(props: BlockComponentProps) {
    return Probe(props)
  }
  const layout: Layout = {
    version: 1,
    blocks: [{ id: 'p', type: 'probe', className: 'p-4', slots: { children: [{ id: 't', type: 'text', props: { text: 'Inner text' } }] } }],
  }
  const definitions = [...defaultBlocks(), { type: 'probe', label: 'Probe', fields: [], slots: [{ name: 'children' }] }] as never

  it('gives a marked component the shape on the site and the stored block on the canvas', () => {
    const components = { probe: withBlockShape(Probe) }
    seen.length = 0
    const html = renderToStaticMarkup(createElement(RenderLayout, { layout, blocks: definitions, components }))
    assert.match(html, /Inner text/)
    assert.deepEqual(seen[0], { id: 'p', type: 'probe', slots: { children: [{ id: 't', type: 'text' }] } })
    seen.length = 0
    renderToStaticMarkup(createElement(RenderLayout, { layout, blocks: definitions, components, mode: 'canvas' }))
    assert.equal(seen[0], layout.blocks[0])
  })

  it('gives an unmarked component the stored block', () => {
    seen.length = 0
    renderToStaticMarkup(createElement(RenderLayout, { layout, blocks: definitions, components: { probe: Unmarked } }))
    assert.equal(seen[0], layout.blocks[0])
  })

  it('marks the interactive built-in blocks, also with labels', () => {
    const components = builtinComponents({ labels: { carousel: { previous: 'Back' }, tabs: { pause: 'Hold' }, popup: { close: 'Shut' } } as never, tabsPause: () => null })
    for (const type of ['accordion', 'carousel', 'popup', 'tabs', 'tab', 'filterLink']) {
      assert.ok(readsBlockShape(components[type]), type)
    }
    assert.ok(readsBlockShape(builtinComponents({ labels: { menu: { open: 'Menu' } } as never }).menu))
  })
})
