import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { abTestBlocks } from '../../abtests/blocks'
import { AB_CONFIG_KEY } from '../../abtests/shared'
import { AB_PICK_SCRIPT } from '../../abtests/scripts'
import { defaultBlocks, sectionRefBlock, SECTION_REF_SLOT } from '../../blocks'
import type { Block, Layout } from '../../core'
import { RenderLayout } from '../render/RenderLayout'
import { attachSections } from '../render/sections'
import { AbTest, type AbTestProps } from './AbTest'
import { markAbTests, withAbTestDefinitions } from './live'

const blocks = [...defaultBlocks({ linkCollections: ['pages'] }), sectionRefBlock(), ...abTestBlocks({ linkCollections: ['pages'] })]
const config = { custom: { [AB_CONFIG_KEY]: { slug: 'builder-ab-tests', countsSlug: 'c', endpoint: '/api/builder/ab', linkCollections: ['pages'], consent: false, respectDoNotTrack: true, analytics: false, trustedIpHeader: null } } }

const doc = (n: number) => ({ id: n, url: `/media/${n}.jpg`, width: 800, height: 600 })
const version = (id: string, text: string, image: number, rest: Partial<Block> = {}): Block => ({
  id,
  type: 'abVariant',
  slots: {
    children: [
      { id: `${id}_s`, type: 'stack', slots: { children: [{ id: `${id}_h`, type: 'heading', props: { text, level: '2' } }, { id: `${id}_i`, type: 'image', props: { image: doc(image), priority: true } }, { id: `${id}_v`, type: 'video', props: { url: '/clip.mp4', source: 'url', poster: doc(image + 10) } }] }, ...rest },
    ],
  },
})
const test = (props: Record<string, unknown> = {}): Block => ({ id: 'b_test', type: 'abTest', props: { status: 'running', ...props }, slots: { versions: [version('va', 'First', 1, { attrs: { id: 'pricing' } }), version('vb', 'Second', 2)] } })
const layoutOf = (...list: Block[]): Layout => ({ version: 1, blocks: list })
const render = (layout: Layout) => RenderLayout({ layout, blocks })

/** The props `RenderLayout` gives the client component of a running test. Tests load no lazy code. */
function liveProps(node: ReactNode): AbTestProps | null {
  if (Array.isArray(node)) return node.map(liveProps).find(Boolean) ?? null
  if (!isValidElement(node)) return null
  const props = (node as ReactElement<Record<string, unknown>>).props
  if (props.test && props.versions) return props as unknown as AbTestProps
  return liveProps(props.children as ReactNode) ?? liveProps(Object.values((props.slots as Record<string, ReactNode> | undefined) ?? {}))
}
const htmlOf = (layout: Layout) => renderToStaticMarkup(createElement(AbTest, liveProps(render(layout))!))

const goalOf = (goalPage: unknown) => liveProps(render(markAbTests(layoutOf(test({ goal: 'visit', goalPage })), config, false)))!.test.goal

describe('a test on the site', () => {
  it('costs nothing while it does not run: version A, as if the test was not there', () => {
    const plain = renderToStaticMarkup(render(layoutOf(...version('va', 'First', 1, { attrs: { id: 'pricing' } }).slots!.children!)))
    for (const layout of [layoutOf(test()), markAbTests(layoutOf(test({ status: 'draft' })), config, false), markAbTests(layoutOf(test({ status: 'finished' })), config, false), markAbTests(layoutOf(test()), undefined, false)]) {
      assert.equal(renderToStaticMarkup(render(layout)), plain)
    }
  })
  it('sends version A as HTML and the others in templates', () => {
    const html = htmlOf(markAbTests(layoutOf(test()), config, false))
    assert.match(html, /<div data-ab="b_test" data-abv="va vb" data-abs="50 50" data-abf="d">/)
    const [first, rest] = html.split('<div data-ab-i="1">')
    assert.ok(first!.includes(`<div data-ab-i="0"><script>${AB_PICK_SCRIPT}</script>`))
    assert.ok(first!.includes('First') && first!.endsWith('<noscript></noscript></div>'))
    assert.match(rest!, /^<template>.*Second.*<\/template><\/div><script>/s)
  })
  it('loads nothing ahead', () => {
    const html = htmlOf(markAbTests(layoutOf(test()), config, false))
    assert.ok(!/rel="preload"|loading="eager"|fetchpriority|<video[^>]* poster=/i.test(html), html)
    assert.match(html, /data-ab-poster="\/media\/11.jpg"/)
    assert.match(html, /preload="none"/)
  })
  it('gives every version the anchor of version A', () => {
    assert.equal(htmlOf(markAbTests(layoutOf(test()), config, false)).match(/id="pricing"/g)?.length, 2)
  })
  it('marks the blocks whose click is the goal', () => {
    const outside: Block = { id: 'cta', type: 'button', props: { label: 'Go', link: { type: 'url', url: '/x' } } }
    const html = renderToStaticMarkup(render(markAbTests(layoutOf(outside, test({ goal: 'block', goalBlocks: ['cta', 'va_h'] })), config, false)))
    assert.match(html, /<a[^>]*data-ab-goal="b_test"/)
  })
  it('resolves the page of the goal, loaded or typed', () => {
    assert.equal(goalOf({ type: 'url', url: '/thanks/' }), 'p:/thanks')
    assert.equal(goalOf({ type: 'reference', reference: { relationTo: 'pages', value: { id: 3, slug: 'done' } } }), 'p:/done')
    assert.equal(goalOf({ type: 'reference', reference: { relationTo: 'pages', value: 3 } }), '')
  })
  it('previews every test in draft mode, and leaves out a hidden version', () => {
    assert.match(liveProps(render(markAbTests(layoutOf(test({ status: 'draft' })), config, true)))!.test.flags, /p/)
    const hidden = test()
    hidden.slots!.versions![1]!.hidden = true
    assert.equal(liveProps(render(markAbTests(layoutOf(hidden), config, false))), null)
  })
  it('is one test on every page that shows its saved section', async () => {
    const saved = { id: 7, blocks: [test({ goal: 'block', goalBlocks: ['va_h'] })] }
    const attached = await attachSections(layoutOf({ id: 'ref', type: 'sectionRef', props: { section: 7 } }), blocks, async () => new Map([[7, saved]]))
    const block = markAbTests(attached, config, false).blocks[0]!.slots![SECTION_REF_SLOT]![0]!
    const props = liveProps(render(layoutOf(block)))!
    assert.equal(props.test.key, 'b_test')
    assert.deepEqual(props.test.versions, ['va', 'vb'])
    assert.deepEqual(block.props!.goalBlocks, ['ref_va_h'])
  })
  it('adds the test definitions to a site’s own list once', () => {
    const own = defaultBlocks()
    const list = withAbTestDefinitions(own, config)
    assert.ok(list.some((block) => block.type === 'abTest'))
    assert.equal(withAbTestDefinitions(own, config), list)
    assert.equal(withAbTestDefinitions(own, undefined), own)
  })
})
