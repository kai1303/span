import test from 'node:test'
import assert from 'node:assert/strict'
import { finishesEdit, isSaveShortcut } from '../src/design-system/primitives/inlineEdit.ts'

const enter = { key: 'Enter', ctrlKey: false, metaKey: false, isComposing: false }

test('single-line Enter finishes an edit while notes retain newlines', () => {
  assert.equal(finishesEdit(enter, true), true)
  assert.equal(finishesEdit(enter), false)
  assert.equal(finishesEdit({ ...enter, key: 'Tab' }), false)
})

test('Escape and the save shortcut finish both kinds of inline input', () => {
  for (const singleLine of [true, false]) {
    for (const action of [{ key: 'Escape' }, { ctrlKey: true }, { metaKey: true }]) {
      const event = { ...enter, ...action }
      assert.equal(finishesEdit(event, singleLine), true)
      assert.equal(finishesEdit({ ...event, isComposing: true }, singleLine), false)
    }
  }
})

test('explicit forms reserve the save shortcut and leave plain Enter and composition alone', () => {
  assert.equal(isSaveShortcut(enter), false)
  assert.equal(isSaveShortcut({ ...enter, metaKey: true }), true)
  assert.equal(isSaveShortcut({ ...enter, ctrlKey: true }), true)
  assert.equal(isSaveShortcut({ ...enter, ctrlKey: true, isComposing: true }), false)
  assert.equal(isSaveShortcut({ ...enter, metaKey: true, key: 'Escape' }), false)
})
