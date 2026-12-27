import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem, emptyWorkspace } from '../src/workspace.ts'
import { confirmedSnapshot } from '../src/domains/workspace/confirmedSnapshot.ts'

const project = { ...draftItem('project'), title: 'Reliability' }
const child = draftItem('issue', false, project.id)
const other = draftItem('issue')
const saved = { revision: 9, data: { ...emptyWorkspace, items: [child, project, other] } }
const result = { ...project, updated: 100, title: 'New title', team: true }

test('a confirmed save uses the returned row, preserves other edits and propagates project membership', () => {
  const next = confirmedSnapshot(saved, project, result, '"10"')
  assert.equal(next.revision, 10)
  assert.deepEqual(next.data.items, [result, { ...child, team: true }, other])
  assert.equal(child.team, false)
  assert.equal(project.title, 'Reliability')
})

test('a create is inserted once and its revision is available for the next save', () => {
  const created = { ...draftItem('issue'), title: 'New', updated: 200 }
  const next = confirmedSnapshot(saved, created, created, '"10"')
  const updated = confirmedSnapshot(next, created, { ...created, title: 'Changed' }, '"11"')
  assert.equal(updated.data.items.length, saved.data.items.length + 1)
  assert.equal(updated.data.items[0].title, 'Changed')
  assert.equal(updated.revision, 11)
})

test('unconfirmed, mismatched or skipped revisions require a full refresh', () => {
  for (const tag of [null, 'W/"10"', '"8"', '"12"'])
    assert.equal(confirmedSnapshot(saved, project, result, tag), undefined)
  for (const row of [undefined, other, { ...result, kind: 'issue' }])
    assert.equal(confirmedSnapshot(saved, project, row, '"10"'), undefined)
})
