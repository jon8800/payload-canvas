import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { isPanelsKey, NO_HIDDEN_PANELS, panelsKeyText, parseHidden, serializeHidden, toggledPanels } from './collapse'

const key = (over: Partial<KeyboardEvent>) => ({ key: '\\', code: 'Backslash', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...over }) as KeyboardEvent

describe('toggledPanels', () => {
  it('flips one panel', () => {
    assert.deepEqual(toggledPanels(NO_HIDDEN_PANELS, 'left'), { left: true, right: false })
    assert.deepEqual(toggledPanels({ left: true, right: true }, 'right'), { left: true, right: false })
  })

  it('both: hides both while either shows, shows both when both are hidden', () => {
    assert.deepEqual(toggledPanels(NO_HIDDEN_PANELS, 'both'), { left: true, right: true })
    assert.deepEqual(toggledPanels({ left: true, right: false }, 'both'), { left: true, right: true })
    assert.deepEqual(toggledPanels({ left: true, right: true }, 'both'), NO_HIDDEN_PANELS)
  })
})

describe('stored hidden panels', () => {
  it('round-trips and stores nothing when both show', () => {
    assert.equal(serializeHidden(NO_HIDDEN_PANELS), null)
    assert.deepEqual(parseHidden(serializeHidden({ left: true, right: false })), { left: true, right: false })
    assert.deepEqual(parseHidden(serializeHidden({ left: true, right: true })), { left: true, right: true })
  })

  it('reads anything else as both showing', () => {
    for (const raw of [null, '', 'nope', '[]', '{"left":"yes"}', '42']) assert.deepEqual(parseHidden(raw), NO_HIDDEN_PANELS)
  })
})

describe('isPanelsKey', () => {
  it('is Ctrl+\\ or ⌘\\', () => {
    assert.equal(isPanelsKey(key({ ctrlKey: true })), true)
    assert.equal(isPanelsKey(key({ metaKey: true })), true)
    assert.equal(panelsKeyText(false), 'Ctrl+\\')
    assert.equal(panelsKeyText(true), '⌘\\')
  })

  it('uses the physical key when the layout types something else there', () => {
    assert.equal(isPanelsKey(key({ ctrlKey: true, key: '#' })), true)
    assert.equal(isPanelsKey(key({ ctrlKey: true, key: '\\', code: 'IntlBackslash' })), true)
  })

  it('needs the modifier alone', () => {
    assert.equal(isPanelsKey(key({})), false)
    assert.equal(isPanelsKey(key({ ctrlKey: true, shiftKey: true })), false)
    assert.equal(isPanelsKey(key({ ctrlKey: true, altKey: true })), false)
    assert.equal(isPanelsKey(key({ ctrlKey: true, key: 'b', code: 'KeyB' })), false)
  })
})
