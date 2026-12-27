import assert from 'node:assert/strict'
import test from 'node:test'
import { draftChanged } from '../src/design-system/draftChanges.ts'
import { linkedCount } from '../src/editor/removal.ts'
import { draftItem, emptyWorkspace, removeItem } from '../src/workspace.ts'

test('reverting optional fields, assignments and labels leaves a clean draft', () => {
  const before = draftItem('project')
  assert.equal(draftChanged(before, { ...before, summary: '', labels: [], owner: undefined }), false)
  assert.equal(draftChanged({ ...before, labels: ['One'] }, { ...before, labels: [] }), true)
  assert.equal(draftChanged({ ...before, minutes: 0 }, before), true)
  assert.equal(draftChanged(before, { ...before, pinned: true }), true)
})

test('nested milestones, results and dates protect unsaved work', () => {
  const baseline = { milestones: [{ title: 'Release', target: '2026-12-30' }], keyResults: [{ value: 0 }] }
  assert.equal(draftChanged(baseline, structuredClone(baseline)), false)
  for (const change of [
    { milestones: [] },
    { milestones: [{ title: 'Release', target: '' }] },
    { keyResults: [{ value: 1 }] },
  ]) {
    assert.equal(draftChanged(baseline, { ...baseline, ...change }), true)
  }
})

test('delete impact counts each unlinked record once and matches workspace removal', () => {
  const items = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ({ ...draftItem('issue'), id }))
  const [target, first, second, third, fourth, fifth] = items
  Object.assign(first, { owner: target.id, people: [target.id] })
  second.projectId = target.id
  third.objectiveId = target.id
  fourth.sourceId = target.id
  fifth.people = [target.id]
  assert.equal(linkedCount(target.id, items), 5)
  const after = removeItem({ ...emptyWorkspace, items }, target.id)
  assert.equal(after.items.length, 6)
  assert.equal(linkedCount(target.id, after.items), 0)
})
