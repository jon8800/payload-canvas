import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { Block, Layout, Operation } from '../../core/types'
import { addedSectionText, clipName, createUndoNotices, deletedText, descendantCount, type UndoToasts } from './notify'
import { createEditorStore } from './store'

const heading = (id: string): Block => ({ id, type: 'heading', props: { text: id } })
const stack = (id: string, ...children: Block[]): Block => ({ id, type: 'stack', slots: { children } })
const layout = (...blocks: Block[]): Layout => ({ version: 1, blocks })
const insert = (block: Block, index: number): Operation => ({ type: 'insert', block, to: { parentId: null, index } })
const ids = (l: Layout) => l.blocks.map((b) => b.id)

/** A fake toast list: the open messages by id, with their handlers. */
function fakeToasts() {
  const open = new Map<string, { text: string; onUndo: () => void; onClose: () => void }>()
  const toasts: UndoToasts = {
    show: (id, text, handlers) => open.set(id, { text, ...handlers }),
    dismiss: (id) => open.delete(id),
  }
  const only = () => {
    assert.equal(open.size, 1, 'one message is open')
    return [...open.values()][0]!
  }
  return { toasts, open, only }
}

describe('message text', () => {
  it('counts the blocks inside at every depth', () => {
    assert.equal(descendantCount(heading('a')), 0)
    assert.equal(descendantCount(stack('s', heading('a'), stack('t', heading('b'), heading('c')))), 4)
  })

  it('names the deleted block and what was inside it', () => {
    assert.equal(deletedText('Hero', 0), 'Deleted Hero')
    assert.equal(deletedText('Hero', 1), 'Deleted Hero and 1 block inside it')
    assert.equal(deletedText('Hero', 23), 'Deleted Hero and 23 blocks inside it')
    assert.equal(deletedText('Hero', 1200, ), 'Deleted Hero and 1,200 blocks inside it')
  })

  it('cuts a long name to 40 characters, never inside an emoji', () => {
    assert.equal(clipName('Hero'), 'Hero')
    const long = clipName('Aleksandra Wiśniewska-Kowalczyk’s testimonials for the Q3 Board Deck')
    assert.equal(Array.from(long).length, 40)
    assert.ok(long.endsWith('…'))
    assert.equal(clipName('Line one\nLine two'), 'Line one Line two')
    const emoji = clipName(`${'a'.repeat(38)}🦊🦊🦊`)
    assert.ok(!emoji.includes('�') && emoji.endsWith('🦊…'))
    assert.equal(addedSectionText('A'.repeat(60)), `Added the ${'A'.repeat(39)}… section`)
  })

  it('names an added section once', () => {
    assert.equal(addedSectionText('Hero'), 'Added the Hero section')
    assert.equal(addedSectionText('Pricing section'), 'Added the Pricing section')
    assert.equal(addedSectionText('  '), 'Added the new section')
  })
})

describe('undo messages', () => {
  it('Undo reverses exactly the edit the message names', () => {
    const store = createEditorStore(layout(heading('a')))
    const { toasts, open, only } = fakeToasts()
    const notices = createUndoNotices(toasts)
    store.apply(insert(heading('b'), 1))
    store.apply(insert(stack('s', heading('c')), 2))
    notices.show(store, 'Added Stack')
    only().onUndo()
    assert.deepEqual(ids(store.getState().layout), ['a', 'b'])
    assert.equal(open.size, 0, 'the message closes')
    assert.equal(store.getState().redoStack.length, 1, 'redo still has the change')
  })

  it('closes when the user makes another edit, so a late Undo cannot reverse the wrong change', () => {
    const store = createEditorStore(layout(heading('a')))
    const { toasts, open } = fakeToasts()
    const notices = createUndoNotices(toasts)
    store.apply(insert(heading('b'), 1))
    notices.show(store, 'Added Heading')
    const message = [...open.values()][0]!
    store.apply({ type: 'update', id: 'a', props: { text: 'A!' } })
    assert.equal(open.size, 0)
    message.onUndo()
    assert.deepEqual(ids(store.getState().layout), ['a', 'b'], 'the block stays')
    assert.equal(store.getState().undoStack.length, 2, 'nothing was undone')
  })

  it('closes when the user undoes the change another way (Ctrl+Z)', () => {
    const store = createEditorStore(layout(heading('a')))
    const { toasts, open } = fakeToasts()
    const notices = createUndoNotices(toasts)
    store.apply({ type: 'remove', id: 'a' })
    notices.show(store, 'Deleted Heading')
    store.undo()
    assert.equal(open.size, 0)
    assert.deepEqual(ids(store.getState().layout), ['a'])
  })

  it('stays open for selection changes, and a new message replaces the old one', () => {
    const store = createEditorStore(layout(heading('a')))
    const { toasts, only } = fakeToasts()
    const notices = createUndoNotices(toasts)
    store.apply(insert(heading('b'), 1))
    notices.show(store, 'Added Heading')
    store.select('a')
    store.hover('b')
    assert.equal(only().text, 'Added Heading')
    store.apply({ type: 'remove', id: 'a' })
    notices.show(store, 'Deleted Heading')
    assert.equal(only().text, 'Deleted Heading')
    only().onUndo()
    assert.deepEqual(ids(store.getState().layout), ['a', 'b'], 'only the delete is undone')
  })

  it('a message that closed by itself stops watching the store', () => {
    const store = createEditorStore(layout(heading('a')))
    const { toasts, open, only } = fakeToasts()
    const notices = createUndoNotices(toasts)
    store.apply(insert(heading('b'), 1))
    notices.show(store, 'Added Heading')
    const message = only()
    message.onClose()
    open.clear()
    store.apply(insert(heading('c'), 2))
    message.onUndo()
    assert.deepEqual(ids(store.getState().layout), ['a', 'b', 'c'])
  })

  it('shows nothing when the edit made no undo step', () => {
    const store = createEditorStore(layout(heading('a')))
    const { toasts, open } = fakeToasts()
    createUndoNotices(toasts).show(store, 'Added Heading')
    assert.equal(open.size, 0)
  })
})
