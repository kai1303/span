import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem, emptyWorkspace, saveItem } from '../src/workspace.ts'
import {
  commitmentIndex,
  confidence,
  initial,
  lanes,
  matches,
  overdueDays,
  queues,
  rate,
  tabsFor,
} from '../src/domains/stakeholders/commitments/commitments.ts'
import { deadlineSchedule } from '../src/domains/stakeholders/commitments/deadlines.ts'
import { validate } from '../src/domains/stakeholders/domain.ts'

const today = '2026-12-26'
const aria = { ...draftItem('stakeholder'), title: 'Aria Park' }
const maya = { ...draftItem('person'), title: 'Maya Chen' }
const project = { ...draftItem('project'), title: 'Payment migration' }
const forecast = {
  ...draftItem('commitment'),
  title: 'Send the launch forecast',
  projectId: project.id,
  people: [aria.id, maya.id],
  target: '2026-12-25',
  status: 'In Progress',
}
const due = {
  ...draftItem('commitment'),
  title: 'Publish update',
  owner: maya.id,
  target: today,
  health: 'Blocked',
}
const later = {
  ...draftItem('commitment'),
  title: 'Confirm schedule',
  owner: aria.id,
  target: '2027-01-02',
  health: 'At risk',
}
const unscheduled = { ...draftItem('commitment'), title: 'Share notes', health: 'On track' }
const done = { ...due, id: 'done', status: 'Completed', target: '2026-12-23' }
const canceled = { ...later, id: 'canceled', status: 'Canceled', target: today }
const task = { ...draftItem('issue'), sourceId: forecast.id, title: 'Get confirmation' }
const items = [
  aria,
  maya,
  project,
  forecast,
  due,
  later,
  unscheduled,
  done,
  canceled,
  task,
  draftItem('decision'),
]
const index = commitmentIndex(items, today)
const find = (patch) => matches(index, { ...initial, ...patch })

test('stakeholders, owners and participants remain separate', () => {
  const row = index.details.get(forecast.id)
  assert.equal(row.owner, undefined)
  assert.deepEqual(row.stakeholders, [aria])
  assert.deepEqual(row.participants, [maya])
  assert.deepEqual(row.followUps, [task])
  assert.deepEqual(find({ owner: '-', stakeholder: aria.id, project: project.id, status: 'In Progress' }), [
    forecast,
  ])
  assert.deepEqual(find({ owner: aria.id, stakeholder: aria.id }), [])
  assert.deepEqual(find({ stakeholder: maya.id }), [])
  assert.deepEqual(find({ stakeholder: '-', owner: aria.id, status: 'Backlog' }), [later])
})

test('search, empty results and all quick counts agree', () => {
  for (const query of ['  ARIA park ', 'Maya chen', 'Payment migration', 'Get confirmation', 'FORECAST']) {
    const rows = find({ query, project: project.id })
    assert.deepEqual(rows, [forecast])
    assert.deepEqual(queues(rows, today).dueToday, [])
    assert.deepEqual(
      tabsFor(rows, today).map((t) => t.count),
      [1, 1, 1, 0, 0, 1],
    )
  }
  assert.deepEqual(
    tabsFor(find({ query: 'Engineering' }), today).map((t) => t.count),
    [0, 0, 0, 0, 0, 0],
  )
  const groups = queues(index.rows, today)
  assert.deepEqual(groups.overdue, [forecast])
  assert.deepEqual(groups.dueToday, [due])
  assert.deepEqual(groups.risk, [due, later])
  assert.deepEqual(groups.withoutOwner, [forecast, unscheduled])
  for (const { key, count } of tabsFor(index.rows, today)) assert.equal(count, groups[key].length)
})

test('board assigns each commitment once and changing confidence preserves status and date', () => {
  const { groups, closed } = lanes(index.rows)
  assert.equal(groups.flatMap((g) => g.items).length, 4)
  assert.deepEqual(new Set([...groups.flatMap((g) => g.items), ...closed]), new Set(index.rows))
  assert.deepEqual(closed, [done, canceled])
  assert.equal(confidence(forecast), 'Unassessed')
  assert.deepEqual(rate(forecast, 'Blocked'), { ...forecast, health: 'Blocked' })
  assert.equal(rate(due, 'Unassessed').health, undefined)
  assert.equal(overdueDays(done, today), 0)
  assert.equal(overdueDays(forecast, today), 1)
  assert.equal(overdueDays({ ...forecast, target: '2024-02-28' }, '2024-03-01'), 2)
})

test('calendar navigates deadlines across year boundaries and keeps undated items reachable', () => {
  const { open } = queues(index.rows, today)
  const first = deadlineSchedule(open, today)
  assert.deepEqual(first.due, [forecast])
  assert.equal(first.next, today)
  const selected = { dates: first.key, day: '2027-01-02' }
  const last = deadlineSchedule(open, today, selected)
  assert.equal(last.previous, today)
  assert.deepEqual(last.due, [later])
  assert.deepEqual(last.undated, [unscheduled])
  assert.deepEqual(deadlineSchedule([forecast], today, selected).due, [forecast])
  assert.deepEqual(deadlineSchedule([unscheduled], today).undated, [unscheduled])
})

test('rescheduling and delivery preserve links and remove past due alerts', () => {
  const moved = { ...forecast, target: today, owner: maya.id }
  validate(moved, items)
  const saved = saveItem({ ...emptyWorkspace, items }, moved)
  assert.equal(queues(commitmentIndex(saved.items, today).rows, today).overdue.length, 0)
  const delivered = saveItem(saved, { ...moved, status: 'Completed' })
  const after = commitmentIndex(delivered.items, today)
  const result = after.rows.find((item) => item.id === forecast.id)
  assert.ok(result.completedAt)
  assert.equal(queues(after.rows, today).open.includes(result), false)
  assert.deepEqual(after.details.get(result.id).stakeholders, [aria])
  assert.deepEqual(after.details.get(result.id).followUps, [task])
})
