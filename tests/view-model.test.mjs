import test from 'node:test'
import assert from 'node:assert/strict'
import { filterView, emptyGroup, breakdown, groupedRows } from '../src/design-system/viewModel.ts'
import { dueBucket, groupPreset } from '../src/collections/dimensions.ts'
import { progressHistory, projectMilestones } from '../src/domains/delivery/tracking.ts'
import { projectUpdate, reviewProject } from '../src/domains/delivery/review.ts'
import { draftItem, saveItem, emptyWorkspace } from '../src/workspace.ts'

const fields = [
  { label: 'Status', read: (r) => r.status },
  { label: 'Label', read: (r) => r.labels },
  { label: 'Owner', read: (r) => r.owner, name: (v) => 'Lead ' + v },
]
const rows = [
  { status: 'Active', owner: 'a', labels: ['x', 'x', 'y'] },
  { status: 'Active', owner: 'b', labels: ['z'] },
  { status: 'Done', owner: 'b', labels: [] },
  { status: 'Done', owner: '', labels: ['z'] },
]
const rule = (field, values, exclude = false) => ({ field, values, exclude })
test('nested OR within AND respects exclusions, missing values, empty groups and multiple labels', () => {
  const q = {
    mode: 'and',
    children: [
      rule('Status', ['Active']),
      { mode: 'or', children: [rule('Label', ['x', 'z']), rule('Owner', ['a'])] },
      rule('Label', ['y'], true),
    ],
  }
  assert.deepEqual(filterView(rows, fields, q), [rows[1]])
  assert.deepEqual(filterView(rows, fields, { mode: 'or', children: [emptyGroup(), rule('Label', [''])] }), [
    rows[2],
  ])
  assert.deepEqual(filterView(rows, fields, { mode: 'and', children: [emptyGroup()] }), rows)
  assert.deepEqual(filterView(rows, fields, { mode: 'or', children: [rule('Owner', [''])] }), [rows[3]])
})
test('breakdown counts a label once per row and grouping keeps input order', () => {
  assert.equal(breakdown(rows, fields[1]).find((v) => v.value === 'x').count, 1)
  assert.deepEqual(
    groupedRows(rows, fields[2]).map((g) => [g.title, g.rows.length]),
    [
      ['Lead a', 1],
      ['Lead b', 2],
      ['None', 1],
    ],
  )
  assert.equal(groupedRows(rows, fields[2])[1].rows[0], rows[1])
})
test('date presets stay in their bucket across week and year boundaries', () => {
  for (const day of ['2026-12-27', '2026-12-28'])
    for (const label of ['Overdue', 'This week', 'Next week', 'Later', '']) {
      assert.equal(dueBucket(groupPreset('Due', label, day).target, day), label)
    }
  assert.deepEqual(groupPreset('Owner', 'a', '2026-12-27'), { owner: 'a' })
})
test('milestones match roadmap task labels, scoped subtask counts and cancellations', () => {
  const m = { ...draftItem('issue', false, 'p'), title: 'Beta', labels: ['milestone'], target: '2026-11-01' }
  const child = { ...draftItem('issue', false, 'p'), status: 'Completed', sourceId: m.id }
  const items = [
    m,
    child,
    { ...child, status: 'Canceled' },
    { ...m, projectId: 'b' },
    { ...m, status: 'Canceled' },
  ]
  assert.deepEqual(projectMilestones('p', items), [
    { id: m.id, title: 'Beta', target: m.target, completed: 1, total: 1, done: false },
  ])
})
test('progress uses recorded updates plus today, deduplicates days and skips legacy notes', () => {
  const p = { ...draftItem('project'), title: 'Beta' }
  const a = projectUpdate(p, 'Update', '2026-11-01', { complete: 3, total: 7, health: 'At risk' })
  const data = saveItem(saveItem(emptyWorkspace, p), a)
  assert.equal(data.items.find((r) => r.id === a.id).goal, 7)
  const review = reviewProject(
    p,
    [
      { ...a, updated: 42 },
      { ...a, id: 'old', value: 2, updated: 10 },
      projectUpdate(p, 'Before tracking', '2026-10-31'),
    ],
    '2026-11-04',
  )
  assert.deepEqual(progressHistory(review, '2026-11-04'), [
    { date: '2026-11-01', done: 3, scope: 7 },
    { date: '2026-11-04', done: 0, scope: 0 },
  ])
})
