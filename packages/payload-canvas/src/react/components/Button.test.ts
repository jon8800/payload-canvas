import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { createElement, type SVGProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { defaultBlocks } from '../../blocks'
import { RenderLayout } from '../render/RenderLayout'
import type { BlockComponentProps } from '../render/types'
import { Button, buttonComponent } from './Button'
import { builtinComponents, type IconMap } from './builtins'

const Arrow = (props: SVGProps<SVGSVGElement>) => createElement('svg', { ...props, viewBox: '0 0 16 16' })
const icons = { arrowRight: Arrow } satisfies IconMap<'arrowRight'>
const link = { href: '/contact' }

function SiteLink(props: { href: string; className?: string; children?: unknown }) {
  return createElement('a', { ...props, 'data-site-link': '' })
}

const render = (props: Record<string, unknown>, extra: Partial<BlockComponentProps> = {}) =>
  renderToStaticMarkup(
    createElement(buttonComponent(icons), {
      block: { id: 'b', type: 'button' },
      props,
      className: 'btn',
      slots: {},
      attributes: {},
      partAttributes: { icon: { className: 'builder-css' } },
      mode: 'site',
      ...extra,
    }),
  )

describe('button icon', () => {
  test('draws the icon after the label by default, as decoration sized to the text', () => {
    assert.equal(
      render({ label: 'Go', link, icon: 'arrowRight' }),
      '<a href="/contact" class="btn"><span>Go</span><svg class="builder-css" style="width:1em;height:1em;flex-shrink:0" aria-hidden="true" focusable="false" viewBox="0 0 16 16"></svg></a>',
    )
  })

  test('draws it before the label with iconPosition start', () => {
    assert.match(render({ label: 'Back', link, icon: 'arrowRight', iconPosition: 'start' }), /^<a href="\/contact" class="btn"><svg[^>]*><\/svg><span>Back<\/span><\/a>$/)
  })

  test('the icon part’s classes replace the text size', () => {
    const html = render(
      { label: 'Go', link, icon: 'arrowRight' },
      { block: { id: 'b', type: 'button', partClassName: { icon: 'size-5' } }, partAttributes: { icon: { className: 'size-5 builder-css' } } },
    )
    assert.match(html, /<svg class="size-5 builder-css" aria-hidden="true"/)
  })

  test('marks only the label for inline editing on the canvas', () => {
    const html = render({ label: 'Go', link, icon: 'arrowRight' }, { mode: 'canvas', attributes: { 'data-block-id': 'b' } })
    assert.match(html, /^<a data-block-id="b" href="\/contact" class="btn"><span data-builder-text="label">Go<\/span><svg/)
  })

  test('without an icon, or with an unknown one, the markup is the plain button', () => {
    const plain = '<a href="/contact" class="btn">Go</a>'
    assert.equal(render({ label: 'Go', link }), plain)
    assert.equal(render({ label: 'Go', link, icon: 'rocket' }), plain)
    assert.equal(render({ label: 'Go', link, icon: 'toString' }), plain)
    const base = { block: { id: 'b', type: 'button' }, className: 'btn', slots: {}, attributes: {}, partAttributes: {}, mode: 'site' as const }
    assert.equal(renderToStaticMarkup(createElement(Button, { ...base, props: { label: 'Go', link, icon: 'arrowRight' } })), plain)
  })

  test('builtinComponents({ icons }) holds the button, one component per map', () => {
    assert.equal(builtinComponents({ icons }).button, buttonComponent(icons))
    assert.equal(builtinComponents().button, undefined)
  })

  test('renders through RenderLayout with the site’s link component', () => {
    const blocks = defaultBlocks({ button: { icons: ['arrowRight'] } })
    const html = renderToStaticMarkup(
      createElement(RenderLayout, {
        blocks,
        components: builtinComponents({ icons }),
        linkComponent: SiteLink,
        layout: { version: 1, blocks: [{ id: 'b', type: 'button', className: 'gap-2', props: { label: 'Go', link: { type: 'url', url: '/x' }, icon: 'arrowRight' } }] },
      } as never),
    )
    assert.match(html, /<a href="\/x" class="gap-2 builder-css" data-site-link=""><span>Go<\/span><svg/)
  })
})
