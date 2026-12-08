import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { defaultBlocks } from '../../blocks'
import {
  applyOperation,
  bindingRelations,
  normalizeLayout,
  validateLayout,
  bindingValue,
  checkAttrs,
  parseStyleText,
  repeatRowContext,
  resolveBlockBindings,
  toHtmlId,
  validateBindings,
  type Block,
  type Layout,
  type TemplateContext,
} from '../../core'
import { RenderLayout } from '../index'
import { pageLinks } from './lists'
import { Pager } from '../components/Pager'

const blocks = defaultBlocks()
const render = (layout: Layout, context: TemplateContext, mode: 'site' | 'canvas' = 'site') =>
  renderToStaticMarkup(createElement(RenderLayout, { layout, blocks, context, mode }))

const guide: TemplateContext = {
  collection: 'guides',
  doc: {
    id: 1,
    title: 'Trail guide',
    region: 'north-coast',
    tags: ['easy', 'family'],
    stops: [
      { id: 's1', name: 'Harbour Lookout', colour: '#0f766e', kind: 'view' },
      { id: 's2', name: '2 Falls', colour: '#c2410c', kind: 'swim' },
    ],
  },
}

describe('$attrs bindings', () => {
  it('sets the id, the ARIA label, a data attribute and a CSS variable from fields', () => {
    const block: Block = {
      id: 'b',
      type: 'stack',
      attrs: { id: 'fixed', style: { '--gap': '2rem' } },
      bindings: { '$attrs.id': 'title', '$attrs.ariaLabel': 'title', '$attrs.data.region': 'region', '$attrs.style.--paint': 'stops.0.colour' },
    }
    const bound = resolveBlockBindings(block, guide, undefined)
    assert.deepEqual(bound.attrs, { id: 'trail-guide', ariaLabel: 'Trail guide', data: { region: 'north-coast' }, style: { '--gap': '2rem', '--paint': '#0f766e' } })
    assert.equal(bound.bindings, undefined)
  })

  it('leaves a value that does not fit unbound, so the literal attribute stays', () => {
    const context: TemplateContext = { collection: 'x', doc: { bad: 'red; background: url(x)', digits: '123' } }
    const block: Block = { id: 'b', type: 'stack', attrs: { id: 'keep' }, bindings: { '$attrs.style.--paint': 'bad', '$attrs.id': 'digits' } }
    const bound = resolveBlockBindings(block, context, undefined)
    assert.deepEqual(bound.attrs, { id: 'keep' })
    assert.deepEqual(bound.bindings, { '$attrs.style.--paint': 'bad', '$attrs.id': 'digits' })
    assert.equal(toHtmlId('Brand & Strategy'), 'brand-strategy')
    assert.equal(toHtmlId('Café crème'), 'cafe-creme')
    assert.equal(toHtmlId('42'), null)
  })

  it('keeps a fixed CSS variable beside a bound one: stored, saved, validated and rendered', () => {
    const block: Block = { id: 'b', type: 'stack', attrs: { style: { '--m': '1' } }, bindings: { '$attrs.style.--r': 'region' } }
    // The save normalises the layout: the fixed variable stays (it was dropped before 0.6.36).
    const saved = normalizeLayout({ version: 1, blocks: [block] })
    assert.deepEqual(saved.blocks[0]!.attrs, { style: { '--m': '1' } })
    // A bad variable drops only itself.
    assert.deepEqual(normalizeLayout({ version: 1, blocks: [{ ...block, attrs: { style: { '--m': '1', bad: 'x', '--n': 'a;b' } } }] }).blocks[0]!.attrs, { style: { '--m': '1' } })
    // The inspector's write: an update operation keeps both the variable and the binding.
    const updated = applyOperation({ version: 1, blocks: [{ id: 'b', type: 'stack', bindings: { '$attrs.style.--r': 'region' } }] }, { type: 'update', id: 'b', attrs: { style: { '--m': '1' } } })
    assert.ok(updated.ok)
    assert.deepEqual(updated.layout.blocks[0]!.attrs, { style: { '--m': '1' } })
    assert.deepEqual(updated.layout.blocks[0]!.bindings, { '$attrs.style.--r': 'region' })
    assert.equal(validateLayout(saved, blocks).filter((e) => e.path.includes('attrs')).length, 0)
    const html = render({ version: 1, blocks: [{ ...block, slots: { children: [{ id: 't', type: 'text', props: { text: 'x' } }] } }] }, guide)
    assert.match(html, /style="--m:1;--r:north-coast"/)
  })

  it('checks static CSS variables and reads them from the inspector text', () => {
    assert.deepEqual(checkAttrs({ style: { '--paint': ' #fff ', '--empty': '' } }), { style: { '--paint': '#fff' } })
    assert.match(String(checkAttrs({ style: { paint: 'red' } })), /starts with "--"/)
    assert.match(String(checkAttrs({ style: { '--a': 'red;color:blue' } })), /cannot hold/)
    assert.deepEqual(parseStyleText('--paint: #c2410c;\n\n--size=2rem'), { '--paint': '#c2410c', '--size': '2rem' })
    assert.match(String(parseStyleText('--a: x}')), /Line 1/)
  })

  it('renders per row in a repeat: each row its own id, label and variable, on the site and the canvas', () => {
    const layout: Layout = {
      version: 1,
      blocks: [
        {
          id: 'r',
          type: 'repeat',
          props: { path: 'stops' },
          slots: {
            item: [
              {
                id: 'card',
                type: 'stack',
                attrs: { id: 'stop' },
                bindings: { '$attrs.id': 'name', '$attrs.ariaLabel': 'name', '$attrs.style.--paint': 'colour' },
                slots: { children: [{ id: 't', type: 'text', bindings: { text: 'name' } }] },
              },
            ],
          },
        },
      ],
    }
    const site = render(layout, guide)
    assert.match(site, /id="harbour-lookout" aria-label="Harbour Lookout" style="--paint:#0f766e"/)
    // "2 Falls" is no valid id: that row keeps the stored id only in the first copy rule (copies drop a fixed id).
    assert.match(site, /aria-label="2 Falls" style="--paint:#c2410c"/)
    assert.doesNotMatch(site, /id="stop"[^>]*aria-label="2 Falls"/)
    const canvas = render(layout, guide, 'canvas')
    assert.match(canvas, /style="--paint:#0f766e"/)
    assert.match(canvas, /style="--paint:#c2410c"/)
  })

  it('validateBindings flags an attribute binding key that names no attribute', () => {
    const layout: Layout = { version: 1, blocks: [{ id: 'h', type: 'heading', props: { text: 'x' }, bindings: { '$attrs.role': 'title', '$attrs.style.paint': 'title' } }] }
    const errors = validateBindings(layout, blocks, { guides: [{ path: 'title', label: 'Title', type: 'text' }] }, 'guides')
    assert.equal(errors.length, 2)
  })
})

describe('the label formatter', () => {
  const relations = bindingRelations([
    {
      slug: 'guides',
      fields: [
        { name: 'region', type: 'select', options: [{ label: 'North coast', value: 'north-coast' }, 'inland'] },
        { name: 'tags', type: 'select', hasMany: true, options: [{ label: 'Easy walk', value: 'easy' }, { label: 'Family', value: 'family' }] },
        { name: 'stops', type: 'array', fields: [{ name: 'kind', type: 'radio', options: [{ label: 'Lookout', value: 'view' }, { label: 'Swimming hole', value: 'swim' }] }] },
      ],
    },
  ])

  it('shows the option label of a select, radio and hasMany select', () => {
    assert.equal(bindingValue(guide, 'region|label', { relations }), 'North coast')
    assert.equal(bindingValue(guide, 'tags|label', { relations }), 'Easy walk, Family')
    assert.equal(bindingValue(guide, 'tags|label:/', { relations }), 'Easy walk/Family')
    assert.equal(bindingValue(guide, 'From {{region|label}}', { relations }), 'From North coast')
    // An option without its own label, and no relations: the stored values.
    assert.equal(bindingValue({ ...guide, doc: { ...guide.doc, region: 'inland' } }, 'region|label', { relations }), 'inland')
    assert.equal(bindingValue(guide, 'tags|label'), 'easy, family')
  })

  it('$item in a repeat over a hasMany select takes the options of the repeat path, on the site and the canvas', () => {
    const row = repeatRowContext('family', 1, guide, '', 'tags')
    assert.equal(bindingValue(row, '$item|label', { relations }), 'Family')
    // A path with row numbers and $page. at the top level find the same field.
    assert.equal(bindingValue(repeatRowContext('easy', 0, guide, '', '$page.tags'), '$item|label', { relations }), 'Easy walk')
    const layout: Layout = {
      version: 1,
      blocks: [{ id: 'r', type: 'repeat', props: { path: 'tags' }, slots: { item: [{ id: 't', type: 'text', props: { text: 'Tag' }, bindings: { text: '$item|label' } }] } }],
    }
    for (const mode of ['site', 'canvas'] as const) {
      const html = renderToStaticMarkup(createElement(RenderLayout, { layout, blocks, context: guide, mode, relations }))
      assert.match(html, /Easy walk.*Family/s, mode)
      assert.doesNotMatch(html, />easy</, mode)
    }
  })

  it('reads the options of an array row field inside a repeat', () => {
    const row = repeatRowContext((guide.doc.stops as unknown[])[1], 1, guide, '', 'stops')
    assert.deepEqual(row.fieldsOf, { collection: 'guides', prefix: 'stops' })
    assert.equal(bindingValue(row, 'kind|label', { relations }), 'Swimming hole')
    assert.equal(bindingValue(row, 'kind|uppercase', { relations }), 'SWIM')
  })
})

describe('decorative images', () => {
  it('renders alt="" even when the media and the block have alt text', () => {
    const image = { id: 7, url: '/m/7.png', filename: '7.png', mimeType: 'image/png', alt: 'A lighthouse' }
    const layout = (props: Record<string, unknown>): Layout => ({ version: 1, blocks: [{ id: 'i', type: 'image', props: { image, ...props } }] })
    assert.match(renderToStaticMarkup(createElement(RenderLayout, { layout: layout({}), blocks })), /alt="A lighthouse"/)
    assert.match(renderToStaticMarkup(createElement(RenderLayout, { layout: layout({ alt: 'Own text', decorative: true }), blocks })), /alt=""/)
  })
})

describe('Newer and Older links', () => {
  it('pageLinks gives the pages before and after, with pageParam and with pagePath', () => {
    const query = pageLinks({ rp: '2', tag: 'css' }, 2, 3, 'rp', '/reviews')
    assert.equal(query.previous, '/reviews?tag=css')
    assert.equal(query.next, '/reviews?tag=css&rp=3')
    const path = pageLinks(null, 2, 3, 'page', '/blog', '/blog/page/{page}')
    assert.equal(path.previous, '/blog')
    assert.equal(path.next, '/blog/page/3')
    assert.equal(pageLinks(null, 1, 3).previous, undefined)
    assert.equal(pageLinks(null, 3, 3).next, undefined)
  })

  it('renders them around the numbers: hidden or disabled at the ends, with their own labels and parts', () => {
    const first = pageLinks(null, 1, 3, 'page', '/blog', '/blog/page/{page}')
    const pager = (prevNext: 'none' | 'hide' | 'disable', pages = first) =>
      renderToStaticMarkup(createElement(Pager, { pages, label: 'Pages', listId: 'l', prevNext, prev: { label: 'Newer posts', className: 'p' }, next: { label: '', className: 'n' } }))
    assert.doesNotMatch(pager('none'), /data-page-step/)
    assert.doesNotMatch(pager('hide'), /Newer posts/)
    assert.match(pager('hide'), /<a href="\/blog\/page\/3">3<\/a><a href="\/blog\/page\/2" rel="next" data-page-step="next" class="n">Older<\/a><\/nav>$/)
    assert.match(pager('disable'), /^<nav aria-label="Pages"><span aria-disabled="true" data-page-step="prev" class="p">Newer posts<\/span>/)
    const last = pageLinks(null, 3, 3, 'page', '/blog', '/blog/page/{page}')
    assert.match(pager('hide', last), /<a href="\/blog\/page\/2" rel="prev" data-page-step="prev" class="p">Newer posts<\/a>/)
    assert.doesNotMatch(pager('hide', last), /Older/)
  })

  it('the collection list passes its props and parts to the pager', async () => {
    const pages = pageLinks(null, 2, 3)
    const layout: Layout = {
      version: 1,
      blocks: [
        {
          id: 'l',
          type: 'collectionList',
          props: { collection: 'posts', paginate: 'pages', prevNext: 'hide', prevLabel: 'Newer', nextLabel: 'Older', $items: [{ id: 1 }], $pages: pages },
          partClassName: { pagePrev: 'step-prev', pageNext: 'step-next' },
          slots: { item: [{ id: 't', type: 'text', props: { text: 'Item' } }] },
        },
      ],
    }
    const html = renderToStaticMarkup(createElement(RenderLayout, { layout, blocks }))
    assert.match(html, /<a href="\?" rel="prev" data-page-step="prev" class="step-prev builder-css">Newer<\/a>/)
    assert.match(html, /<a href="\?page=3" rel="next" data-page-step="next" class="step-next builder-css">Older<\/a>/)
  })
})
