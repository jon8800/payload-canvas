import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { linkField } from '../../../blocks'
import type { BlockDefinition } from '../../../core/types'
import { FALLBACK_TOKENS } from '../styles/tokens'
import { overflowClasses, setOnPhones, setWhereItApplies } from './classes'
import { contrast, distance, hex, readableColor, shadeWithContrast, type Rgba } from './color'
import { altFromName, closest, emptyInEveryLocale, headingFixes, linkSpots, linkTarget, pageFor, summaryOf, type HeadingInfo } from './content'
import { seoFieldsOf } from './seo'
import { settled } from './settled'

const rgb = (r: number, g: number, b: number): Rgba => ({ r, g, b, a: 1 })
const white = rgb(255, 255, 255)

describe('waiting for the last edits before Publish', () => {
  it('says yes once they are saved, and no when they are still on their way', async () => {
    const start = Date.now()
    assert.equal(await settled(() => Date.now() - start < 150, 2000), true)
    assert.equal(await settled(() => true, 50), false)
  })
})

describe('readable colours', () => {
  it('measures contrast as WCAG does', () => {
    assert.equal(contrast(rgb(0, 0, 0), white), 21)
    assert.equal(contrast(rgb(118, 118, 118), white).toFixed(2), '4.54')
  })

  it('finds the closest shade that passes, on light and on dark, with the same hue', () => {
    for (const [color, background] of [[rgb(120, 170, 230), white], [rgb(30, 60, 120), rgb(20, 20, 24)]] as const) {
      const shade = shadeWithContrast(color, background, 4.5)!
      assert.ok(contrast(shade, background) >= 4.5)
      assert.ok(contrast(shade, background) < 6, hex(shade))
      assert.ok(shade.b > shade.r, 'still blue')
    }
  })

  it('takes a theme colour that is close, else a shade of the same colour', () => {
    const grey = rgb(170, 170, 170)
    assert.deepEqual(readableColor(grey, white, 4.5, [{ name: 'muted', color: rgb(100, 100, 100) }, { name: 'brand', color: rgb(180, 0, 60) }])?.name, 'muted')
    const teal = { name: 'teal', color: rgb(0, 146, 137) }
    assert.notEqual(readableColor(rgb(68, 68, 68), rgb(17, 17, 17), 4.5, [teal])?.name, 'teal', 'grey text stays grey')
    const orange = readableColor(rgb(255, 170, 60), white, 4.5, [{ name: 'ink', color: rgb(10, 10, 40) }])!
    assert.equal(orange.token, false)
    assert.ok(distance(orange.color, rgb(255, 170, 60)) < distance(rgb(10, 10, 40), rgb(255, 170, 60)))
  })
})

const page = (...levels: (number | [number, null])[]): HeadingInfo[] => levels.map((l, i) => (Array.isArray(l) ? { level: l[0], blockId: null, text: '', size: 20 } : { level: l, blockId: `h${i}`, text: '', size: 40 - i }))
const fix = (list: HeadingInfo[], needs = true) => Object.fromEntries(headingFixes(list, needs))

describe('headings', () => {
  it('leaves a good page alone', () => {
    assert.deepEqual(fix(page(1, 2, 3, 3, 2, 3)), {})
    assert.deepEqual(fix(page(2, 3), false), {}, 'a saved section needs no main heading')
  })

  it('gives the page one main heading: the largest near the top', () => {
    const list = page(2, 2, 3)
    list[1]!.size = 60
    assert.deepEqual(fix(list), { h1: 1, h2: 2 })
  })

  it('keeps one main heading and closes gaps', () => {
    assert.deepEqual(fix(page(1, 1, 4)), { h1: 2, h2: 3 })
    assert.deepEqual(fix(page(1, 4, 4, 5, 4, 2)), { h1: 2, h2: 2, h3: 3, h4: 2 }, 'equal headings stay equal')
    assert.deepEqual(fix(page(1, [1, null], 3)), { h0: 2, h2: 2 })
  })
})

describe('links', () => {
  const definition: BlockDefinition = {
    type: 'menu',
    label: 'Menu',
    fields: [linkField({ collections: ['pages'] }), { name: 'items', type: 'array', fields: [{ name: 'label', type: 'text' }, linkField({ collections: ['pages', 'posts'] })] }],
  }

  it('finds every link of a block, and where each goes', () => {
    const spots = linkSpots({ id: 'm', type: 'menu', props: { items: [{ label: 'A', link: { type: 'url', url: '/a' } }, { label: 'B' }] } }, definition)
    assert.deepEqual(spots.map((s) => [s.path, s.collections]), [['link', ['pages']], ['items.0.link', ['pages', 'posts']], ['items.1.link', ['pages', 'posts']]])
    assert.deepEqual(spots.map((s) => linkTarget(s.value).kind), ['empty', 'url', 'empty'])
    assert.equal(linkTarget({ url: '#' }).kind, 'empty')
    assert.equal(linkTarget({ type: 'reference', reference: 3 }).kind, 'document')
  })

  const pages = [
    { collection: 'pages', id: 1, title: 'Contact', slug: 'contact' },
    { collection: 'pages', id: 2, title: 'Our services', slug: 'services' },
    { collection: 'pages', id: 3, title: 'About the studio', slug: 'about' },
    { collection: 'posts', id: 4, title: 'Services for schools', slug: 'services-for-schools' },
  ]

  it('guesses the page from the words, and never when unsure', () => {
    assert.equal(pageFor('Contact us', pages)?.id, 1)
    assert.equal(pageFor('See our services', pages)?.id, 2)
    assert.equal(pageFor('About', pages)?.id, 3)
    assert.equal(pageFor('Learn more', pages), null)
    assert.equal(pageFor('Book a table', pages), null)
    assert.equal(pageFor('News', [{ ...pages[0]!, title: 'News' }, { ...pages[1]!, title: 'News', slug: 'x' }]), null)
  })

  it('finds a misspelt address', () => {
    assert.equal(closest('contct', pages, (p) => p.slug)?.id, 1)
    assert.equal(closest('pricing', pages, (p) => p.slug), null)
  })
})

describe('texts', () => {
  it('is empty only when no language has it', () => {
    const list = [{ props: { text: '' } }, { props: { text: ' ' }, locales: { de: { text: '' } } }, { props: { text: '' }, locales: { de: { text: 'Hallo' } } }, { props: { text: 'Hi' } }]
    assert.deepEqual(list.map((rest) => emptyInEveryLocale({ id: 'a', type: 'text', ...rest }, 'text')), [true, true, false, false])
  })
  it('reads a description from a good file name only', () => {
    assert.equal(altFromName('red-bike_front view.jpg'), 'Red bike front view')
    for (const name of ['IMG_2041.jpg', 'photo.png', 'a81f3cc09d2e.webp', 'Screenshot 2026-01-02.png']) assert.equal(altFromName(name), '', name)
  })

  it('shortens at a sentence, else at a word', () => {
    assert.equal(summaryOf('We build sites. We love them a lot.', 20), 'We build sites.')
    assert.equal(summaryOf('One very long sentence without an end', 20), 'One very long…')
  })
})

describe('class fixes', () => {
  const tokens = { ...FALLBACK_TOKENS, colors: [{ name: 'ink', value: '#111' }] }

  it('changes the class that shows', () => {
    assert.equal(setWhereItApplies('p-4 text-red-500', 'text-color', 'ink', 'xl', tokens), 'p-4 text-ink')
    assert.match(setWhereItApplies('text-red-500 md:text-red-300', 'text-color', 'ink', 'xl', tokens), /^text-red-500 md:text-ink$/)
  })

  it('changes phones only, and keeps the look on larger screens', () => {
    assert.deepEqual(setOnPhones('grid grid-cols-3 gap-4', 'grid-cols', '1', tokens).split(' ').toSorted(), ['gap-4', 'grid', 'grid-cols-1', 'md:grid-cols-3'])
    assert.deepEqual(setOnPhones('grid grid-cols-3 md:grid-cols-4', 'grid-cols', '1', tokens).split(' ').toSorted(), ['grid', 'grid-cols-1', 'md:grid-cols-4'])
    assert.deepEqual(overflowClasses('flex', 'wrap', tokens).split(' ').toSorted(), ['flex', 'flex-wrap', 'md:flex-nowrap'])
    assert.match(overflowClasses('w-[900px]', 'width', tokens), /max-w-full/)
  })
})

describe('search fields', () => {
  it('finds the SEO group inside tabs', () => {
    const fields = [{ type: 'tabs', tabs: [{ label: 'Content', fields: [{ name: 'title', type: 'text' }] }, { name: 'meta', label: 'SEO', fields: [{ type: 'row', fields: [{ name: 'title', type: 'text' }] }, { name: 'description', type: 'textarea' }, { name: 'image', type: 'upload' }] }] }]
    assert.deepEqual(seoFieldsOf(fields), { group: 'meta', title: 'title', description: 'description', image: 'image' })
    assert.equal(seoFieldsOf([{ name: 'meta', type: 'json' }]).group, null)
  })
})
