import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Payload } from 'payload'

import { defaultBlocks } from '../../blocks'
import type { Block, Layout } from '../../core'
import { moreStatusText } from '../components/MoreList'
import { cssLength, cssTimeMs, MORE_STAGGER_CAP, moreRevealOf, readingOrder, revealTiming, staggerIndexes } from '../components/moreReveal'
import { loadLayoutData, RenderLayout } from '../index'
import { listQueries, listRequest, loadedLists, MAX_MORE_ITEMS, pageHref } from './lists'

const blocks = defaultBlocks()
const docs = Array.from({ length: 23 }, (_, i) => ({ id: i + 1, title: `Doc ${i + 1}` }))
const list = (props: Record<string, unknown> = {}): Block => ({
  id: 'l',
  type: 'collectionList',
  props: { collection: 'posts', limit: 5, paginate: 'more', ...props },
  className: 'grid',
  slots: { item: [{ id: 'l_t', type: 'text', bindings: { text: 'title' } }] },
})
const layout = (props?: Record<string, unknown>): Layout => ({ version: 1, blocks: [list(props)] })

function fakePayload() {
  const calls: Array<{ limit?: number; page?: number }> = []
  const payload = {
    logger: { error() {} },
    collections: { posts: { config: {} } },
    async find(args: { limit?: number; page?: number }) {
      calls.push({ limit: args.limit, page: args.page })
      const limit = args.limit ?? docs.length
      const page = args.page ?? 1
      return { docs: docs.slice((page - 1) * limit, page * limit), totalPages: Math.ceil(docs.length / limit) }
    },
  } as unknown as Payload
  return { payload, calls }
}

const noVars = () => ''
const box = (top: number, left: number, height = 100) => ({ top, left, right: left + 100, height })
const render = (loaded: Layout) => renderToStaticMarkup(createElement(RenderLayout, { layout: loaded, blocks }))

describe('Load more lists (paginate: "more")', () => {
  it('reads the page from the query and loads every match in one request', () => {
    const [query] = listQueries(layout({ pageParam: 'n' }), null, { n: '3' })
    assert.equal(query!.more, true)
    assert.equal(query!.page, 3)
    assert.equal(query!.pageParam, 'n')
    assert.deepEqual(listRequest(query!), { limit: MAX_MORE_ITEMS, sort: '-createdAt' })
  })

  it('shows the first batches, hides the rest and links to one batch more', async () => {
    const { payload, calls } = fakePayload()
    const loaded = await loadLayoutData(layout(), blocks, payload, { query: { page: '2', tag: 'css' }, path: '/news' })
    assert.deepEqual(calls, [{ limit: MAX_MORE_ITEMS, page: undefined }])
    const [own] = loadedLists(loaded)
    assert.equal(own!.docs.length, 23)
    assert.deepEqual(
      { ...own!.pages!.more, hrefs: own!.pages!.more!.hrefs.slice(0, 3) },
      { shown: 10, batch: 5, total: 23, hrefs: ['/news?tag=css', '/news?tag=css&page=2', '/news?tag=css&page=3'] },
    )
    assert.equal(own!.pages!.more!.hrefs.length, 5)
    const html = render(loaded)
    // Every item is in the page, so search engines see them all.
    assert.equal(html.match(/Doc \d+/g)!.length, 23)
    assert.match(html, /<style>\[data-list-more="[^"]+"\]>:nth-child\(n\+11\)\{display:none!important\}<\/style>/)
    assert.match(html, /<div class="grid builder-css" id="([^"]+)" data-list-more="\1">/)
    // Before hydration the button is a link to one batch more (it works without JavaScript). Its
    // box is never the scroll anchor, so the page does not follow it down as the list grows.
    assert.match(html, /<div style="overflow-anchor:none"><a href="\/news\?tag=css&amp;page=3" data-load-more="">Load more<\/a><\/div>/)
    assert.match(html, /<output style="[^"]+"><\/output>/)
    // No page links.
    assert.doesNotMatch(html, /<nav/)
  })

  it('takes its label and classes, and leaves the button out once everything shows', async () => {
    const { payload } = fakePayload()
    const styled = { ...list({ moreLabel: 'Show more stories' }), partClassName: { loadMore: 'btn', pager: 'row' } }
    const html = render(await loadLayoutData({ version: 1, blocks: [styled] }, blocks, payload))
    assert.match(html, /<div class="row builder-css" style="overflow-anchor:none"><a href="\?page=2" data-load-more="" class="btn builder-css">Show more stories<\/a><\/div>/)
    const all = render(await loadLayoutData(layout(), blocks, fakePayload().payload, { query: { page: '9' } }))
    assert.doesNotMatch(all, /data-load-more|<style>/)
    assert.equal(all.match(/Doc \d+/g)!.length, 23)
  })

  it('hides by element: an item of two blocks hides two elements per item', async () => {
    const two: Block = { ...list(), slots: { item: [{ id: 'a', type: 'text', bindings: { text: 'title' } }, { id: 'b', type: 'divider' }] } }
    const html = render(await loadLayoutData({ version: 1, blocks: [two] }, blocks, fakePayload().payload))
    assert.match(html, /:nth-child\(n\+11\)/)
  })

  it('with as "none", renders only the shown items and a link', async () => {
    const html = render(await loadLayoutData(layout({ as: 'none' }), blocks, fakePayload().payload))
    assert.equal(html.match(/Doc \d+/g)!.length, 5)
    assert.match(html, /<a href="\?page=2" data-load-more="">Load more<\/a>/)
  })

  it('puts the page in the path with pagePath', async () => {
    const loaded = await loadLayoutData(layout(), blocks, fakePayload().payload, { path: '/blog', pagePath: '/blog/page/{page}', currentPage: 2 })
    const more = loadedLists(loaded)[0]!.pages!.more!
    assert.equal(more.shown, 10)
    assert.deepEqual(more.hrefs.slice(0, 3), ['/blog', '/blog/page/2', '/blog/page/3'])
  })

  it('writes the status line and page addresses', () => {
    assert.equal(moreStatusText('{count} more shown, {shown} of {total}', { count: 5, shown: 15, total: 23 }), '5 more shown, 15 of 23')
    assert.equal(pageHref({ a: '1', page: '4' })(1), '?a=1')
    assert.equal(pageHref(null)(1), '?')
  })

  it('takes the reveal from moreReveal: rise by default, fade, or at once', () => {
    assert.equal(moreRevealOf(undefined), 'rise')
    assert.equal(moreRevealOf('spin'), 'rise')
    assert.equal(moreRevealOf('fade'), 'fade')
    assert.equal(moreRevealOf('none'), 'none')
  })

  it('reads the reveal timing from the CSS variables, with defaults', () => {
    assert.deepEqual(revealTiming(noVars, 'rise'), { duration: 400, stagger: 40, distance: '1rem', ease: 'cubic-bezier(0.16, 1, 0.3, 1)' })
    assert.equal(revealTiming(noVars, 'fade').distance, '0px')
    const vars: Record<string, string> = { '--more-duration': ' .3s', '--more-stagger': '60ms', '--more-distance': ' 24px', '--more-ease': ' ease-out' }
    assert.deepEqual(revealTiming((name) => vars[name] ?? '', 'rise'), { duration: 300, stagger: 60, distance: '24px', ease: 'ease-out' })
    assert.equal(revealTiming((name) => (name === '--more-duration' ? '0ms' : ''), 'rise').duration, 0)
  })

  it('reads CSS times', () => {
    assert.equal(cssTimeMs('400ms', 1), 400)
    assert.equal(cssTimeMs(' .5s', 1), 500)
    assert.equal(cssTimeMs('0ms', 1), 0)
    assert.equal(cssTimeMs('', 300), 300)
    assert.equal(cssTimeMs('fast', 300), 300)
    assert.equal(cssLength('0', '1rem'), '0px')
    assert.equal(cssLength('2.5rem', '1rem'), '2.5rem')
    assert.equal(cssLength('calc(1px)', '1rem'), '1rem')
  })

  it('staggers in reading order, whatever the source order', () => {
    // A grid that placed the items away from their source order (CSS order).
    const boxes = [box(200, 0), box(0, 200), box(0, 0), box(2, 100)]
    assert.deepEqual(readingOrder(boxes), [2, 3, 1, 0])
    assert.deepEqual(readingOrder(boxes, true), [1, 3, 2, 0])
    assert.deepEqual(staggerIndexes(boxes, 1000), [3, 2, 0, 1])
    // Off screen or hidden: the cap, so they never hold up the ones on screen.
    assert.deepEqual(staggerIndexes([box(0, 0), box(1200, 0), box(10, 100, 0)], 1000), [0, MORE_STAGGER_CAP, MORE_STAGGER_CAP])
    const many = Array.from({ length: 12 }, (_, at) => box(0, at * 100))
    assert.equal(Math.max(...staggerIndexes(many, 1000)), MORE_STAGGER_CAP)
  })
})
