import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { roadmap, dayPosition } from '../src/domains/delivery/roadmap.ts'
import { axisFor } from '../src/domains/delivery/roadmapAxis.ts'
import { roadmapEvents } from '../src/domains/delivery/roadmapEvents.ts'
import { reviewProject } from '../src/domains/delivery/review.ts'
import { filterReviews } from '../src/domains/delivery/reviewFilters.ts'

const today = '2026-12-26'
const project = {
  ...draftItem('project'),
  id: 'payment',
  title: 'Payment',
  start: '2026-12-06',
  target: '2027-01-05',
  status: 'In Progress',
}
const blocker = {
  ...draftItem('risk', false, project.id),
  id: 'provider',
  category: 'Dependency',
  health: 'High',
  target: '2026-12-28',
}
const linked = (kind, target) => ({ ...draftItem(kind, false, project.id), target })
const key = (ms) => new Date(ms).toISOString().slice(0, 10)

test('adjacent periods are inclusive and today only appears in the current period', () => {
  const previous = roadmap([project], today, 30, -1)
  const current = roadmap([project], today, 30)
  const next = roadmap([project], today, 30, 1)
  assert.equal(key(previous.to), '2026-12-25')
  assert.equal(key(current.from), today)
  assert.equal(key(next.from), '2027-01-25')
  assert.equal(previous.lanes[0].clippedEnd, true)
  assert.equal(current.lanes[0].clippedStart, true)
  assert.equal(next.lanes.length, 0)
  assert.equal(axisFor(next).today, undefined)
  assert.equal(axisFor(previous).today, undefined)
  assert.equal(axisFor(current).today, dayPosition(current, today))
  assert.equal(dayPosition(current, '2026-12-25'), undefined)
  assert.equal(dayPosition(current, ''), undefined)
})

test('month boundaries and week marks use the inclusive date scale including leap days', () => {
  const plan = roadmap([], '2028-02-28', 30)
  const axis = axisFor(plan)
  assert.deepEqual(
    axis.bands.map((b) => b.label),
    ['Feb 2028', 'Mar 2028'],
  )
  assert.equal(axis.bands[1].left, 200 / 30)
  assert.equal(axis.ticks[0].left, dayPosition(plan, '2028-02-28'))
  assert.equal(axis.ticks[1].left, dayPosition(plan, '2028-03-06'))
  assert.equal(dayPosition(plan, '2028-02-29'), 5)
})

test('expansion shows real dependencies and dated milestones without unrelated or canceled work', () => {
  const commitment = linked('commitment', '2026-12-25')
  const decision = linked('decision', today)
  const milestone = { ...linked('issue', '2027-01-01'), labels: ['Milestone'] }
  const items = [
    project,
    blocker,
    milestone,
    decision,
    commitment,
    linked('issue', today),
    linked('decision', ''),
    { ...linked('decision', today), status: 'Canceled' },
    { ...linked('decision', today), projectId: 'other' },
  ]
  const row = reviewProject(project, items, today)
  const events = roadmapEvents(row, items)
  assert.deepEqual(
    events.map((e) => e.label),
    ['Commitment', 'Decision', 'Blocked by', 'Milestone'],
  )
  assert.deepEqual(
    events.map((e) => e.record),
    [commitment, decision, blocker, milestone],
  )
  const resolved = [project, { ...blocker, status: 'Completed' }]
  assert.deepEqual(roadmapEvents(reviewProject(project, resolved, today), resolved), [])
})

test('health and blocker counts reflect only projects in the current window plus unscheduled work', () => {
  const other = { ...draftItem('project'), title: 'Other' }
  const items = [
    project,
    blocker,
    other,
    { ...project, id: 'later', start: '2027-02-01', target: '2027-02-15' },
  ]
  const { lanes, undated } = roadmap(items, today, 30)
  const rows = [...lanes.map((l) => l.project), ...undated].map((p) => reviewProject(p, items, today))
  assert.equal(rows.length, 2)
  assert.deepEqual(
    filterReviews(rows, items, '', '', '', 'blocked').visible.map((r) => r.project.id),
    [project.id],
  )
  assert.equal(filterReviews(rows, items, '', '', 'On track', 'blocked').visible.length, 0)
  assert.equal(filterReviews(rows, items, 'Other', '', '', 'all').visible.length, 1)
})
