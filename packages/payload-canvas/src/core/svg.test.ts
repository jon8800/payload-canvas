import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { svgFile, svgFilename } from './svg'

const file = (code: string, options?: { color?: string }) => {
  const result = svgFile(code, options)
  assert.ok(result.ok, result.ok ? '' : result.error)
  return result
}

describe('svgFile', () => {
  it('makes a file of an inline icon', () => {
    const { svg, notes } = file('<a><svg class="w-6" width="1em" height="1em" viewBox="0 0 24 20" fill="currentColor"><use xlink:href="#a"/><path d="M0 0"/></svg></a>')
    assert.equal(svg, '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="24" height="20" viewBox="0 0 24 20" fill="currentColor"><use xlink:href="#a"/><path d="M0 0"/></svg>')
    assert.match(notes.join(), /text colour/)
  })
  it('adds a viewBox from the size, and keeps what is complete', () => {
    assert.match(file('<svg width="30" height="10px"><path/></svg>').svg, /viewBox="0 0 30 10"/)
    const whole = '<svg xmlns="http://www.w3.org/2000/svg" width="3" height="3" viewBox="0 0 3 3"><path/></svg>'
    assert.deepEqual(file(`<?xml version="1.0"?>\n${whole}\n`), { ok: true, svg: whole, notes: [], single: true })
    assert.equal(svgFile('<svg><path/></svg>').ok, false)
  })
  it('knows an icon from a drawing', () => {
    const shapes = ['<path stroke="currentColor"/>', '<path fill="#f00"/><path style="fill:#00f"/>']
    assert.deepEqual(shapes.map((inner) => file(`<svg viewBox="0 0 1 1" fill="none">${inner}</svg>`).single), [true, false])
  })
  it('gives a picture its colour', () => {
    assert.match(file('<svg viewBox="0 0 1 1"><path fill="currentColor"/></svg>', { color: '#c2410c' }).svg, /<path fill="#c2410c"\/>/)
    assert.equal(svgFile('<svg viewBox="0 0 1 1"/></svg>', { color: '"><script>' }).ok, false)
  })
  it('takes out what could run', () => {
    const { svg, notes } = file(
      '<svg viewBox="0 0 1 1" onload="alert(1)"><script>alert(1)</script><SCRIPT href="x"/><foreignObject><b>x</b></foreignObject><a href="javascript:alert(1)"><path onclick=\'x()\' d="M1 1"/></a></svg>',
    )
    assert.doesNotMatch(svg, /script|onload|onclick|foreignObject|<b>/i)
    assert.match(svg, /<path d="M1 1"\/>/)
    assert.match(notes.join(), /removed/)
  })
  it('refuses what it cannot clean', () => {
    for (const inner of ['<path onclick=alert(1) />', '<x:script>1</x:script>', '<scr<script></script>ipt>alert(1)</script>', '<image href="data:image/svg+xml,x"/>', '<style>@import "x";</style>']) {
      assert.equal(svgFile(`<svg viewBox="0 0 1 1">${inner}</svg>`).ok, false, inner)
    }
    assert.equal(svgFile('<p>no</p>').ok, false)
  })
  it('names the file', () => {
    assert.deepEqual([svgFilename('Ácme  logo!', 'x1'), svgFilename('—', 'x1')], ['acme-logo-x1.svg', 'drawing-x1.svg'])
  })
})
