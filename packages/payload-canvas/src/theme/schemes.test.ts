import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { hexToOklchValue } from './colors'
import { themeCss } from './css'
import { cleanSchemes, oppositeColors, schemeId, schemesCss, schemeTokens } from './schemes'

const light = { primary: '#1f4536', background: '#faf7f0', foreground: '#1b1b18' }

describe('colour schemes', () => {
  it('makes ids that are safe in a selector, and keeps the first of each', () => {
    assert.equal(schemeId('  Dark Green! '), 'dark-green')
    assert.equal(schemeId('"] { x'), 'x')
    const list = [{ name: 'Dark', colors: { background: '#111111' } }, { name: 'dark', colors: { background: '#222222' } }, { name: 'Empty' }, { name: '!!', colors: { background: '#111111' } }, null]
    assert.deepEqual(cleanSchemes(list).map((s) => s.id), ['dark'])
    assert.deepEqual(cleanSchemes('x'), [])
  })

  it('makes a readable dark version of light colours, and back', () => {
    const dark = oppositeColors(light)
    assert.ok(hexToOklchValue(dark.background)!.l < 0.25)
    assert.ok(hexToOklchValue(dark.foreground)!.l > 0.9)
    const brand = hexToOklchValue(dark.primary)!
    assert.ok(brand.l > 0.68)
    assert.ok(Math.abs(brand.h - hexToOklchValue(light.primary)!.h) < 12, 'the same green')
    assert.ok(hexToOklchValue(oppositeColors(dark).background)!.l > 0.9)
    assert.ok(oppositeColors(null).background)
  })

  it('writes one rule per scheme with every derived colour, and the surface below the classes', () => {
    const css = schemesCss({ colors: light, schemes: [{ name: 'Dark', colors: { background: '#101512', foreground: '#f3f3ee' } }], variables: [{ name: 'brand', type: 'color', value: '#aa0000', darkValue: '#ff8888' }] })
    assert.match(css, /^:root:root \[data-scheme="dark"\], :root:root\[data-scheme="dark"\] \{ .*--background: oklch/)
    assert.match(css, /--primary: oklch/, "the theme's own primary, so its text colour is derived again")
    assert.match(css, /--muted-foreground|--border: oklch/)
    assert.match(css, /--color-brand: #ff8888; color-scheme: dark; \}/)
    assert.match(css, /@layer base \{ :where\(\[data-scheme="dark"\]\) \{ color: var\(--foreground\); background-color: var\(--background\); \} \}/)
  })

  it('is part of the theme CSS, also when the theme sets nothing else', () => {
    assert.match(themeCss({ schemes: [{ name: 'Sand', colors: { background: '#efe6d5' } }] }), /data-scheme="sand".*color-scheme: light/)
    assert.equal(themeCss({}), '')
  })

  it('gives the editor names and colours for a preview', () => {
    assert.deepEqual(Object.keys(schemeTokens({ colors: light, schemes: [{ name: 'Dark', colors: { background: '#101512' } }] })[0]!), ['id', 'label', 'background', 'foreground', 'primary'])
  })
})
