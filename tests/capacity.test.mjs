import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { readRoute, routeFor } from '../src/shell/navigation.ts'
import { contributorRoute } from '../src/shell/contributorNavigation.ts'
import * as delivery from '../src/domains/delivery/capacity/model.ts'

const day = '2026-12-21'
const row = (kind, id, patch = {}) => ({ ...draftItem(kind), id, title: id, ...patch })
const pat = row('person', 'pat', { daysOff: [{ start: '2026-12-24', end: '2026-12-27' }] })
const lee = row('person', 'lee')
const task = row('issue', 'ship', { target: day, owner: 'pat' })
const items = [pat, lee, task]
const work = {
  id: 'ship',
  owner: 'pat',
  reviewer: 'lee',
  mode: 'assisted',
  build: 8,
  review: 1,
  prep: 1,
  verify: 3,
  runtime: 4,
}
const plan = {
  start: day,
  weeks: 1,
  buffer: 0,
  team: [
    { id: 'pat', support: 2 },
    { id: 'lee', support: 0 },
  ],
  work: [work],
}
test('capacity is an EM destination and task links keep their canonical page', () => {
  const { page } = readRoute('#/capacity')
  assert.equal(page.label, 'Capacity planning')
  assert.equal(contributorRoute('#/capacity').page.key, 'home')
  assert.equal(routeFor(task, page), 'tasks/ship')
})
test('weekdays, leave, overlapping meetings, support and buffer are deducted once per participant', () => {
  const meet = (id, start, time, minutes, patch = {}) =>
    row('meeting', id, { start, time, minutes, people: ['pat'], ...patch })
  const result = delivery.forecast(
    [
      ...items,
      meet('a', day, '08:30', 90),
      meet('b', day, '09:30', 90),
      meet('c', day, '11:00', 90, { status: 'Canceled' }),
      meet('d', '2026-12-24', '10:00', 60),
    ],
    { ...plan, buffer: 10 },
  )
  const p = result.members[0]
  assert.deepEqual([p.gross, p.leave, p.meetings, p.support, p.reserve, p.available], [40, 16, 2, 2, 2, 18])
  assert.equal(result.available, 54)
})
test('the same scope costs 9 human hours assisted or 4 delegated plus separate runtime', () => {
  const assisted = delivery.forecast(items, plan)
  assert.deepEqual([assisted.human, assisted.review, assisted.runtime], [9, 1, 0])
  const delegated = delivery.forecast(items, { ...plan, work: [{ ...work, mode: 'delegated' }] })
  assert.deepEqual([delegated.human, delegated.review, delegated.runtime], [4, 3, 4])
  assert.deepEqual(
    delegated.members.map((m) => m.load),
    [1, 3],
  )
  assert.equal(task.owner, 'pat')
})
test('review bottlenecks stay visible even when the team has spare time', () => {
  const result = delivery.forecast(items, { ...plan, team: [plan.team[0], { id: 'lee', support: 40 }] })
  assert.ok(result.available > result.human)
  assert.equal(result.members[1].remaining, -1)
  assert.equal(result.over.length, 1)
})
test('unknowns, removed reviewers and closed items cannot produce a false fit', () => {
  const result = delivery.forecast([pat, task], {
    ...plan,
    work: [
      { ...work, build: undefined },
      { ...work, id: 'gone' },
    ],
  })
  assert.equal(result.missing, 1)
  assert.equal(result.unassigned, 1)
  assert.equal(result.stale, 1)
  assert.equal(result.human, 1)
  assert.equal(delivery.forecast([pat, { ...task, status: 'Completed' }], plan).human, 0)
})
test('new plans start with open work due in the window, excluding private follow-ups and undated work', () => {
  const records = [
    ...items,
    row('commitment', 'promise', { target: '2027-01-03' }),
    row('issue', 'future', { target: '2027-01-04' }),
    row('issue', 'backlog'),
    row('growth', 'private'),
    row('issue', 'related', { sourceId: 'private', target: day }),
  ]
  const draft = delivery.newPlan(records, day)
  assert.deepEqual(
    draft.work.map((r) => r.id),
    ['ship', 'promise'],
  )
  assert.equal(delivery.forecast(records, draft).missing, 2)
})

test('saved plans preserve both alternatives and keep the report free of private text', () => {
  const item = delivery.snapshot(plan, delivery.forecast(items, plan), '   Launch  ')
  assert.equal(item.kind, 'report')
  assert.equal(item.title, 'Launch')
  assert.equal(item.capacityPlan.work[0].runtime, 4)
  assert.match(item.body, /9h planned/)
  assert.doesNotMatch(item.body, /ship|pat|lee/)
})
test('delegation needs actual runtime and human verification', () => {
  assert.ok(delivery.effort({ ...work, verify: 0 }, 'delegated').missing)
  assert.ok(delivery.effort({ ...work, runtime: 0 }, 'delegated').missing)
  assert.equal(delivery.effort({ ...work, review: 0 }, 'assisted').missing, false)
})

test('support beyond available time is an overload even without project work', () => {
  const result = delivery.forecast(items, {
    ...plan,
    team: [...plan.team.slice(0, 1), { id: 'lee', support: 45 }],
    work: [{ ...work, review: 0 }],
  })
  assert.equal(result.members[1].available, 0)
  assert.equal(result.members[1].remaining, -5)
  assert.equal(result.ready, false)
})
test('previewing a new reviewer replaces the previous effort and combines self-review once', () => {
  const members = delivery.forecast(items, plan).members
  const next = { ...work, mode: 'delegated', reviewer: 'pat' }
  assert.equal(delivery.projectedLoad(members, next, work).find((m) => m.person.id === 'pat').remaining, 18)
  assert.equal(delivery.projectedLoad(members, next, work).find((m) => m.person.id === 'lee').remaining, 40)
  assert.equal(members[0].remaining, 14)
})
