import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dateKey } from '../src/design-system/dates.ts'
import { filterView } from '../src/design-system/viewModel.ts'
import { actionLog, logFields } from '../src/domains/workspace/actionLog.ts'

const task = { id: 'a', kind: 'issue', title: 'Fix navigation' }
const creation = { revision: 1, record: 'a', kind: 'issue', at: 10, operation: 'created', fields: [] }
const edit = { ...creation, revision: 2, at: 20, operation: 'updated', fields: ['title', 'status'] }

test('the action log orders changes and records reversals at the time they happened', () => {
  const receipt = { id: 3, at: 30, field: 'rejected', after: 'calendar', undone: 50 }
  const rejection = { receipt, title: 'Risk suggestion', state: 'Undone' }
  const action = { receipt: { id: 4, field: 'comparison', at: 40 }, title: 'Duplicate', state: 'Follow up' }
  const log = actionLog([task], [creation, edit], [action, rejection])
  assert.deepEqual(
    log.map((r) => r.at),
    [50, 40, 30, 20, 10],
  )
  assert.deepEqual(
    log.map((r) => r.description),
    [
      'Undone · Rejected · Reserve time',
      'Compared connections',
      'Rejected · Reserve time',
      'Updated task · title, status',
      'Created task',
    ],
  )
  assert.equal(log[0].action, undefined)
  assert.equal(log[3].row, task)
})

test('a suggestion and its record write appear once, even when a claim shares their revision', () => {
  const approval = { receipt: { id: 2, field: 'owner', at: 20, after: 'p' }, title: task.title, row: task }
  const claim = { receipt: { id: 1, field: 'claim', at: 15, after: 'Dismissed' }, title: 'Claim' }
  const log = actionLog([task], [creation, edit], [claim, approval])
  assert.deepEqual(
    log.map((entry) => entry.at),
    [20, 15, 10],
  )
})

test('deleted and unavailable records do not link to an unrelated record', () => {
  const deletion = { ...creation, operation: 'deleted', record: null, revision: 4 }
  const log = actionLog([task], [deletion, { ...edit, kind: 'person' }], [])
  assert.equal(log.length, 1)
  assert.equal(log[0].title, 'Deleted task')
  assert.equal(log[0].row, undefined)
})

test('search combines action, task ID, record, project, field and local date with filters', () => {
  const project = { id: 'p', kind: 'project', title: 'Payments' }
  const row = { ...task, projectId: project.id }
  const items = [project, row]
  const receipt = { id: 3, at: 30, field: 'owner', after: 'p' }
  const approval = { receipt, title: task.title, row, canUndo: true }
  const deleted = { ...edit, operation: 'deleted', revision: 4, record: null, at: 40 }
  const log = actionLog(items, [creation, edit, deleted], [approval])
  const { fields, filter } = logFields(items)
  for (const text of [' TASK-A ', 'payments', 'NAVIGATION', 'status', dateKey(new Date(edit.at))]) {
    assert.deepEqual(filter(log, text, 'Updated'), [log[2]])
  }
  assert.deepEqual(filter(log, 'no', ''), [])
  assert.deepEqual(filter(log, 'TASK-A', 'Deleted'), [])
  assert.deepEqual(filter(log, 'task', 'Deleted'), [log[0]])
  const match = (field, value) =>
    filterView(log, fields, { mode: 'and', children: [{ field, values: [value], exclude: false }] })
  assert.deepEqual(match('Project', 'p'), log.slice(1))
  assert.deepEqual(match('Undo available', 'Yes'), [log[1]])
  assert.deepEqual(match('Action', 'Approved'), [log[1]])
  assert.deepEqual(match('Record type', 'task'), log)
})
