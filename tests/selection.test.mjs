import test from 'node:test'
import assert from 'node:assert/strict'
import { selectRow } from '../src/collections/selection.ts'

const order = ['p3', 'p1', 'p4', 'p2']
const initial = { ids: new Set() }

test('shift selects the visible inclusive range in either direction and keeps its anchor', () => {
  const first = selectRow(initial, 'p1', order, true)
  const forward = selectRow(first, 'p2', order, true)
  const backward = selectRow(forward, 'p3', order, true)
  assert.deepEqual([...first.ids], ['p1'])
  assert.deepEqual([...forward.ids], ['p1', 'p4', 'p2'])
  assert.deepEqual([...backward.ids], ['p3', 'p1'])
})

test('a filtered anchor starts a new range and individual toggles preserve other picks', () => {
  const first = selectRow(initial, 'p1', order, true)
  const filtered = selectRow(first, 'p2', ['p3', 'p2'], true)
  assert.deepEqual([...filtered.ids], ['p2'])
  const extra = selectRow(filtered, 'p3', order, false)
  assert.deepEqual([...extra.ids], ['p2', 'p3'])
  assert.deepEqual([...selectRow(extra, 'p2', order, false).ids], ['p3'])
})
