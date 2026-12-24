import assert from 'node:assert/strict'
import { afterEach, describe, it, mock } from 'node:test'
import type { Payload } from 'payload'

import { compactFontFaces, googleFontFaces } from './fontFaces'

const face = (weight: number, file: string, extra = '') => `/* latin */
@font-face {
  font-family: 'Hanken Grotesk';
  font-style: normal;
  font-weight: ${weight};
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/hankengrotesk/v12/${file}.woff2) format('woff2');
  unicode-range: U+0000-00FF, U+0131, U+0152-0153;${extra}
}
`

describe('compactFontFaces', () => {
  it('makes one rule of the weights that share a file', () => {
    const css = compactFontFaces(face(400, 'a') + face(500, 'a') + face(700, 'a') + face(400, 'b'))!
    assert.deepEqual(css.split('\n').map((rule) => [/\/(\w)\.woff2/.exec(rule)![1], /font-weight:([^}]+)/.exec(rule)![1]]), [['a', '400 700'], ['b', '400']])
    assert.match(css, /unicode-range:U\+0000-00FF,U\+0131,U\+0152-0153;/)
  })
  it('takes nothing but font rules from Google', () => {
    for (const bad of ['', 'body { color: red }', face(400, 'a').replace('fonts.gstatic.com', 'evil.test'), face(400, 'a', "\n  content: '</style><script>';"), face(400, 'a').replace("'Hanken Grotesk'", "'</style>'")]) {
      assert.equal(compactFontFaces(bad), null, bad)
    }
  })
})

describe('googleFontFaces', () => {
  afterEach(() => mock.restoreAll())
  const site = () => {
    const kv = new Map<string, unknown>()
    const warnings: unknown[] = []
    const payload = { kv: { get: async (key: string) => kv.get(key) ?? null, set: async (key: string, value: unknown) => void kv.set(key, value) }, logger: { warn: (entry: unknown) => warnings.push(entry) } }
    return { payload: payload as unknown as Payload, kv, warnings }
  }
  it('asks Google once, and not again after a restart', async () => {
    const answer = mock.method(globalThis, 'fetch', async () => new Response(face(400, 'a')))
    const { payload, kv } = site()
    const [one, two] = await Promise.all([googleFontFaces(payload, 'https://fonts.googleapis.com/css?family=A'), googleFontFaces(payload, 'https://fonts.googleapis.com/css?family=A')])
    assert.equal(one, two)
    assert.match(one!, /@font-face/)
    assert.equal(answer.mock.callCount(), 1)
    assert.equal(kv.size, 1)
  })
  it('gives null when Google does not answer, and tries again after five minutes', async () => {
    const answer = mock.method(globalThis, 'fetch', async () => Promise.reject(new Error('offline')))
    const { payload, warnings } = site()
    const ask = (now: number) => googleFontFaces(payload, 'https://fonts.googleapis.com/css?family=B', now)
    assert.deepEqual([await ask(0), await ask(1000)], [null, null])
    assert.deepEqual([answer.mock.callCount(), warnings.length], [1, 1])
    answer.mock.mockImplementation(async () => new Response(face(400, 'a')))
    assert.match((await ask(6 * 60_000))!, /@font-face/)
  })
  it('leaves a family with hundreds of files to the stylesheet', async () => {
    mock.method(globalThis, 'fetch', async () => new Response(Array.from({ length: 200 }, (_, i) => face(400, `f${i}`)).join('')))
    const { payload, kv } = site()
    assert.equal(await googleFontFaces(payload, 'https://fonts.googleapis.com/css?family=C'), null)
    assert.deepEqual([...kv.values()], [{ rules: null }])
  })
})
