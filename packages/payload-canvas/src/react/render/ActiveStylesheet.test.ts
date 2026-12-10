import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { it } from 'node:test'
import { pathToFileURL } from 'node:url'
import { act, Activity, createElement, Fragment, type ActivityProps } from 'react'
import { renderToString } from 'react-dom/server'
import { defaultBlocks } from '../../blocks'
import { ActiveStylesheet, PAGE_CSS_PRECEDENCE } from './ActiveStylesheet'
import { RenderLayout } from './RenderLayout'

const require = createRequire(import.meta.url)
const lexicalRequire = createRequire(require.resolve('@payloadcms/richtext-lexical'))
const headlessRequire = createRequire(lexicalRequire.resolve('@lexical/headless'))
const { Window: DOMWindow } = await import(pathToFileURL(headlessRequire.resolve('happy-dom')).href)

const HREF = '/api/builder/page-css/0123456789abcdef0123.css'

it('RenderLayout with cssHref puts a stylesheet link in the head and no style tag', () => {
  const layout = { version: 1 as const, blocks: [{ id: 't', type: 'text', props: { text: 'Hello' }, className: 'text-lg' }] }
  const html = renderToString(
    createElement('html', null, createElement('head'), createElement('body', null, createElement(RenderLayout, { layout, blocks: defaultBlocks(), cssHref: HREF }))),
  )
  assert.match(html, new RegExp(`<head><link rel="stylesheet" href="${HREF}" data-precedence="${PAGE_CSS_PRECEDENCE}"/>`))
  assert.doesNotMatch(html, /<style/)
})

// Next.js keeps a page it navigated away from inside a hidden <Activity>.
const pages = (first: 'visible' | 'hidden', second: 'visible' | 'hidden' | null) =>
  createElement(
    Fragment,
    null,
    createElement(Activity, { mode: first, key: 'a' } as unknown as ActivityProps, createElement(ActiveStylesheet, { href: HREF })),
    second ? createElement(Activity, { mode: second, key: 'b' } as unknown as ActivityProps, createElement(ActiveStylesheet, { href: HREF })) : null,
  )

it('switches the stylesheet off while its page is hidden, and keeps a shared one on', async (t) => {
  // No file loads: the test needs only the link element.
  const window = new DOMWindow({ url: 'http://localhost:3000/', settings: { disableCSSFileLoading: true, handleDisabledFileLoadingAsSuccess: true } }) as Window & { happyDOM: { abort(): Promise<void> } }
  const saved = new Map<string, PropertyDescriptor | undefined>()
  for (const [key, value] of Object.entries({ window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true })) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  }
  const { createRoot } = await import('react-dom/client')
  const container = window.document.createElement('div')
  window.document.body.append(container)
  const root = createRoot(container)
  t.after(async () => {
    await act(async () => root.unmount())
    await window.happyDOM.abort()
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  })
  const link = () => window.document.head.querySelector(`link[href="${HREF}"]`) as HTMLLinkElement
  await act(async () => root.render(pages('visible', null)))
  assert.equal(link().getAttribute('data-precedence'), PAGE_CSS_PRECEDENCE)
  assert.equal(link().getAttribute('media'), null)
  await act(async () => root.render(pages('hidden', null)))
  assert.equal(link().getAttribute('media'), 'not all')
  await act(async () => root.render(pages('visible', null)))
  assert.equal(link().getAttribute('media'), null)
  // Two pages with the same CSS: hiding one keeps the sheet on.
  await act(async () => root.render(pages('visible', 'visible')))
  await act(async () => root.render(pages('hidden', 'visible')))
  assert.equal(link().getAttribute('media'), null)
  await act(async () => root.render(pages('hidden', 'hidden')))
  assert.equal(link().getAttribute('media'), 'not all')
})
