import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { replaceSlowRules } from './page'

type Rule = { selectorText?: string; cssText: string; style?: { cssText: string }; cssRules?: Rule[]; insertRule?: unknown; deleteRule?: unknown }

const style = (selectorText: string, body: string): Rule => ({ selectorText, cssText: `${selectorText} { ${body} }`, style: { cssText: body } })

/** A minimal stylesheet or `@layer` block. */
function list(cssRules: Rule[]) {
  return {
    cssText: '@layer',
    cssRules,
    deleteRule: (i: number) => void cssRules.splice(i, 1),
    insertRule(text: string, i: number) {
      const [, selector, body] = /^(.*?) \{ ?(.*?) ?\}$/.exec(text)!
      cssRules.splice(i, 0, style(selector!, body!))
      return i
    },
  }
}

const selectors = (rules: Rule[]): unknown[] => rules.map((rule) => rule.selectorText ?? selectors(rule.cssRules!))

describe('replaceSlowRules', () => {
  it('replaces the rules in place, inside a layer too, and puts them back', () => {
    const drag = 'body:has(.drag-overlay) *'
    const row = '.field-type.row .row__fields:has(> :nth-child(2)) > *'
    const layer = list([style('a', 'color: red'), style(row, 'flex-grow: 1'), style('b', 'color: blue')])
    const sheet = list([style(drag, 'cursor: grabbing'), layer, style(drag, 'cursor: grabbing')])
    const before = structuredClone(selectors(sheet.cssRules))
    const restore = replaceSlowRules([sheet] as never)
    assert.deepEqual(selectors(sheet.cssRules), ['.builder-no-rule', ['a', '.field-type.row .row__fields > :not(:only-child)', 'b'], '.builder-no-rule'])
    assert.equal(layer.cssRules[1]!.style!.cssText, 'flex-grow: 1')
    restore()
    assert.deepEqual(selectors(sheet.cssRules), before)
    assert.equal(sheet.cssRules[0]!.style!.cssText, 'cursor: grabbing')
  })
  it('skips a stylesheet it may not read', () => {
    const blocked = {
      get cssRules(): never {
        throw new Error('SecurityError')
      },
    }
    assert.doesNotThrow(() => replaceSlowRules([blocked] as never)())
  })
})
