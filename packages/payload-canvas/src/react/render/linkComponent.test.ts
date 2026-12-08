import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { defaultBlocks } from '../../blocks'
import type { Block } from '../../core'
import { Menu } from '../components/Menu'
import { defaultComponents } from '../components'
import { builtinComponents } from '../components/builtins'
import { FilterLink } from '../components/builtins/FilterLink'
import { Pager } from '../components/Pager'
import { pageLinks } from './lists'
import { RenderLayout, withClientLinks, withLinkComponent, type BlockComponentProps, type LinkComponentProps } from '../index'
import { readsClientLinks, readsLinkComponent } from './marks'

const blocks = defaultBlocks()
const to = (href: string) => ({ type: 'url', url: href })

/** Stands in for `next/link`: marks its <a> so the test can tell it from a plain one. */
function RouterLink({ children, ...rest }: LinkComponentProps) {
  return createElement('a', { ...rest, 'data-router': '' }, children)
}

const render = (list: Block[], options: Partial<Parameters<typeof RenderLayout>[0]> = {}) =>
  renderToStaticMarkup(createElement(RenderLayout, { layout: { version: 1, blocks: list }, blocks, ...options }))

const layout: Block[] = [
  { id: 'b', type: 'button', props: { label: 'Go', link: to('/about') } },
  { id: 'l', type: 'link', props: { link: to('/blog') }, slots: { children: [{ id: 't', type: 'text', props: { text: 'Blog' } }] } },
]

test('linkComponent renders the links of buttons, link blocks and marked components', () => {
  const html = render(layout, { linkComponent: RouterLink })
  assert.match(html, /<a href="\/about" data-router="">Go<\/a>/)
  assert.match(html, /<a href="\/blog" data-router=""><p>Blog<\/p><\/a>/)
  // Without it: plain <a>.
  assert.doesNotMatch(render(layout), /data-router/)
  // The editor keeps plain links.
  assert.doesNotMatch(render(layout, { linkComponent: RouterLink, mode: 'canvas' }), /data-router/)
})

test('only marked components get the link component', () => {
  const seen: unknown[] = []
  const Plain = ({ linkComponent }: BlockComponentProps) => (seen.push(linkComponent), null)
  const Marked = withLinkComponent(({ linkComponent }: BlockComponentProps) => (seen.push(linkComponent), null))
  render([{ id: 'p', type: 'plain' }, { id: 'm', type: 'marked' }], { linkComponent: RouterLink, components: { plain: Plain, marked: Marked } })
  assert.deepEqual(seen, [undefined, RouterLink])
})

test('the menu renders its links with the link component', () => {
  const items = [{ id: 'a', label: 'About', link: { href: '/about' } }]
  const html = renderToStaticMarkup(
    createElement(Menu, { block: { id: 'm', type: 'menu' }, props: { items, collapse: 'never' }, slots: {}, attributes: {}, partAttributes: {}, mode: 'site', linkComponent: RouterLink }),
  )
  assert.match(html, /<a href="\/about" class="[^"]*" data-router="">About<\/a>/)
})

test('client components get clientLinks, never the link component itself', () => {
  // A function cannot pass from the server to a client component (Next's server next/link is one).
  const seen: Array<Pick<BlockComponentProps, 'linkComponent' | 'clientLinks'>> = []
  const ClientLike = withClientLinks(({ linkComponent, clientLinks }: BlockComponentProps) => (seen.push({ linkComponent, clientLinks }), null))
  render([{ id: 'c', type: 'client' }], { linkComponent: RouterLink, components: { client: ClientLike } })
  render([{ id: 'c', type: 'client' }], { components: { client: ClientLike } })
  assert.deepEqual(seen, [{ linkComponent: undefined, clientLinks: true }, { linkComponent: undefined, clientLinks: undefined }])
  // The default map's menu is marked that way, and so are the list (its page links) and the filter link.
  assert.equal(readsClientLinks(defaultComponents.menu), true)
  assert.equal(readsLinkComponent(defaultComponents.menu), false)
  assert.equal(readsClientLinks(defaultComponents.collectionList), true)
  assert.equal(readsClientLinks(builtinComponents().filterLink), true)
})

test('a filter link renders a link component given to it, without next/link\'s scroll prop', () => {
  const seen: Array<Record<string, unknown>> = []
  const Spy = (props: LinkComponentProps) => (seen.push({ ...props }), RouterLink(props))
  const base = { block: { id: 'f', type: 'filterLink' }, props: { param: 'tag', value: 'css' }, className: 'chip', slots: { children: 'CSS' }, attributes: {}, partAttributes: {} }
  const html = renderToStaticMarkup(createElement(FilterLink, { ...base, mode: 'site', linkComponent: Spy }))
  assert.equal(html, '<a href="?tag=css" class="chip" data-router="">CSS</a>')
  assert.equal('scroll' in seen[0]!, false)
  // The editor keeps a plain link. With clientLinks on the site it is next/link (it writes href
  // last): still an <a href> without JavaScript.
  assert.equal(renderToStaticMarkup(createElement(FilterLink, { ...base, mode: 'canvas', clientLinks: true })), '<a href="?tag=css" class="chip">CSS</a>')
  assert.equal(renderToStaticMarkup(createElement(FilterLink, { ...base, mode: 'site', clientLinks: true })), '<a class="chip" href="?tag=css">CSS</a>')
})

test('page links are <a href> links with or without clientLinks (next/link), so they work without JavaScript', () => {
  const pages = pageLinks(null, 1, 3, 'page', '/blog', '/blog/page/{page}')
  const pager = (clientLinks: boolean) => renderToStaticMarkup(createElement(Pager, { pages, label: 'Pages', listId: 'l', clientLinks }))
  assert.match(pager(false), /<a href="\/blog" aria-current="page">1<\/a><a href="\/blog\/page\/2">2<\/a>/)
  assert.match(pager(true), /<a aria-current="page" href="\/blog">1<\/a><a href="\/blog\/page\/2">2<\/a>/)
})
