// `theme.darkSelector` through the real Payload Local API (memory database): the site's theme CSS
// (`loadTheme`, used by ThemeStyle), the canvas's theme endpoint, the global's field text, and the
// startup check of the option.

import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import { buildConfig, createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'

import { memoryAdapter } from '../plugin/memoryAdapter.test-data'
import { websiteBuilder } from '../plugin'
import { loadTheme } from '../react/theme/ThemeStyle'
import { THEME_PATH } from './config'

const DARK = ["[data-tone='dark']", 'html.night']
const RULE = /:root:root\[data-tone='dark'\], :root:root \[data-tone='dark'\], :root:root:is\(html\.night\), :root:root :is\(html\.night\) \{ --color-brand: #8fd1b4; \}/

const config = (darkSelector: unknown) =>
  buildConfig({
    secret: 'test-secret-not-used-anywhere',
    telemetry: false,
    typescript: { autoGenerate: false },
    db: memoryAdapter().adapter,
    collections: [{ slug: 'users', auth: true, fields: [] }, { slug: 'pages', fields: [{ name: 'title', type: 'text' }] }],
    plugins: [websiteBuilder({ collections: { pages: {} }, blocks: [{ type: 'heading', label: 'Heading', fields: [{ name: 'text', type: 'text' }] }], css: { entry: 'globals.css' }, theme: { darkSelector: darkSelector as never } })],
  })

let payload: Payload

before(async () => {
  payload = await getPayload({ config: await config(DARK) })
  await payload.updateGlobal({
    slug: 'theme-settings' as never,
    data: { variables: [{ name: 'brand', type: 'color', value: '#1f4536', darkValue: '#8fd1b4' }] } as never,
    overrideAccess: true,
    context: { disableRevalidate: true },
  })
})

describe('theme.darkSelector', { concurrency: false, timeout: 60_000 }, () => {
  it('writes the dark values under the selectors on the site and in the canvas endpoint', async () => {
    const theme = await loadTheme(payload)
    assert.match(theme?.css ?? '', RULE)
    assert.doesNotMatch(theme?.css ?? '', /\.dark/)

    const endpoint = (payload.config.endpoints ?? []).find((e) => e.path === THEME_PATH && e.method === 'get')!
    const req = (await createLocalReq({}, payload)) as PayloadRequest
    const body = (await (await endpoint.handler(req)).json()) as { css: string }
    assert.match(body.css, RULE)
  })

  it('names the selectors in the Dark mode field of the global', () => {
    const global = payload.config.globals.find((g) => g.slug === 'theme-settings')!
    assert.match(JSON.stringify(global.fields), /Used in dark mode \(inside \[data-tone='dark'\], html\.night\)/)
  })

  it('stops the app at startup on a value that is not a selector', async () => {
    await assert.rejects(config('.dark { color: red }'), /theme\.darkSelector` must be CSS selectors/)
    await assert.rejects(config([]), /darkSelector` is an empty list/)
  })
})
