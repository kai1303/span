import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { readRoute, routeFor } from '../src/shell/navigation.ts'
import { contributorRoute } from '../src/shell/contributorNavigation.ts'
import {
  departureProgress,
  newDeparture,
  phase,
  ready,
  validDeparture,
} from '../src/domains/people/offboarding/model.ts'
import { initialPlan } from '../src/domains/people/onboarding/model.ts'
import { teamRoster } from '../src/domains/people/roster.ts'
import { record } from '../server/input.ts'
test('offboarding is an EM board with a drawer route', () => {
  const route = readRoute('#/offboarding/employee')
  assert.equal(route.id, undefined)
  assert.equal(route.page.offboardingId, 'employee')
  assert.equal(routeFor({ kind: 'person', id: 'employee' }, route.page), 'team/employee')
  assert.equal(contributorRoute('#/offboarding').page.key, 'home')
})
test('offboarding accepts only complete task orders within each stage', () => {
  const plan = { ...newDeparture(), lastDay: '2026-01-20', work: true }
  const row = { ...draftItem('person'), title: 'Alex', offboarding: plan }
  assert.ok(record.safeParse(row).success)
  plan.taskOrder = ['knowledge', 'work', 'exit', 'equipment']
  assert.ok(record.safeParse(row).success)
  assert.equal(phase(row, plan), 0)
  assert.equal(departureProgress(row, plan)[0].done, 1)
  for (const order of [
    ['exit', 'work', 'knowledge', 'equipment'],
    ['work', 'work', 'exit', 'equipment'],
    ['work', 'knowledge'],
    null,
  ]) {
    assert.ok(!record.safeParse({ ...row, offboarding: { ...plan, taskOrder: order } }).success)
  }
})
test('a completed departure requires each system and preserves the profile', () => {
  const p = { ...newDeparture(), lastDay: '2026-01-20' }
  const row = { ...draftItem('person'), title: 'Alex', offboarding: p, systemAccess: initialPlan().lists[1] }
  assert.equal(phase(row, p), 0)
  assert.ok(record.safeParse(row).success)
  assert.ok(!record.safeParse({ ...row, kind: 'issue' }).success)
  p.work = p.knowledge = true
  assert.equal(phase(row, p), 1)
  assert.deepEqual(departureProgress(row, p), [
    { name: 'Handover', done: 2, total: 2 },
    { name: 'Access removal', done: 0, total: 5 },
    { name: 'Final review', done: 0, total: 2 },
  ])
  p.inventory = p.equipment = p.exit = true
  assert.ok(!ready(row, p))
  p.removals = row.systemAccess.map((t) => ({
    system: t.title,
    date: p.lastDay,
    outcome: 'No access',
    note: 'Checked membership',
  }))
  assert.equal(phase(row, p), 2)
  assert.ok(departureProgress(row, p).every((stage) => stage.done === stage.total))
  assert.ok(ready(row, p))
  assert.equal(teamRoster([row], new Date()).length, 1)
  p.completed = '2026-01-19'
  assert.ok(!validDeparture(row))
  p.completed = p.lastDay
  assert.ok(record.safeParse(row).success)
  assert.equal(teamRoster([row], new Date()).length, 0)
  p.removals[1] = p.removals[0]
  assert.ok(!record.safeParse(row).success)
})
