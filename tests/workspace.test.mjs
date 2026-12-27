import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  emptyWorkspace as empty,
  draftItem,
  saveItem,
  removeItem,
  timeline,
  byRecent,
} from '../src/workspace.ts'
const project = { ...draftItem('project', true), title: 'Release' }
const issue = { ...draftItem('issue', false, project.id), title: 'Check build' }
const data = saveItem(saveItem(empty, project), issue)
test('related issues follow project scope and survive deletion', () => {
  assert.equal(data.items[0].team, true)
  assert.equal(saveItem(data, { ...project, team: false }).items[1].team, false)
  assert.deepEqual(removeItem(data, project.id).items, [{ ...data.items[0], projectId: '' }])
  assert.equal(empty.items.length, 0)
})
test('invalid links, empty titles and inverted ranges are rejected', () => {
  assert.throws(() => saveItem(empty, { ...draftItem('link'), title: 'Bad', body: 'javascript:alert(1)' }))
  assert.throws(() => saveItem(empty, { ...issue, title: '  ' }))
  assert.throws(() => saveItem(empty, { ...project, start: '2026-01-02', target: '2026-01-01' }))
})
test('timeline spans inclusive dates and pins rank first', () => {
  const p = { ...project, start: '2026-01-01', target: '2026-01-10', pinned: true }
  assert.deepEqual(timeline([p]).position(p), { left: '0%', width: '100%' })
  assert.equal(byRecent([data.items[0], p])[0].id, p.id)
})
