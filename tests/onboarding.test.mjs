import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { validate } from '../src/domains/people/domain.ts'
import {
  advance,
  canAdvance,
  due,
  extend,
  initialPlan,
  nextTask,
  stages,
  systemsFor,
  withSystems,
  planFor,
} from '../src/domains/people/onboarding/model.ts'
import { contributorRoute } from '../src/shell/contributorNavigation.ts'
import { readRoute, routeFor } from '../src/shell/navigation.ts'
import { record } from '../server/input.ts'

test('onboarding stays with People and profile links open Team', () => {
  const route = readRoute('#/onboarding/row')
  assert.equal(route.page.onboardingId, 'row')
  assert.equal(route.id, undefined)
  assert.equal(routeFor({ kind: 'person', id: 'row' }, route.page), 'team/row')
  assert.equal(contributorRoute('#/onboarding').page.key, 'home')
})
test('the six checklists are independent and dates follow the local start date', () => {
  const plan = initialPlan()
  assert.equal(plan.lists.length, 6)
  const task = nextTask(plan)
  assert.equal(due(plan, task), '')
  task.done = true
  assert.equal(initialPlan().lists[0][0].done, false)
  assert.throws(() => advance(plan))
  plan.start = '2026-03-10'
  assert.equal(due(plan, task), '2026-03-05')
  assert.equal(canAdvance(plan), false)
  plan.lists[0][1].done = true
  assert.equal(advance(plan).stage, 1)
})
test('templates and progress are scoped by type and require valid owners', () => {
  const row = { ...draftItem('person'), title: 'Employee', onboarding: initialPlan() }
  const manager = { ...draftItem('person'), title: 'Mentor' }
  row.onboarding.lists[0][0].owner = manager.id
  assert.throws(() => validate(row, []), /owner/)
  validate(row, [manager])
  assert.ok(record.safeParse(row).success)
  assert.ok(!record.safeParse({ ...row, kind: 'issue' }).success)
  const template = { ...row, kind: 'position', position: { state: 'Open', seats: 1, skills: '' } }
  assert.ok(record.safeParse(template).success)
  row.onboarding.lists[0][0].done = true
  assert.ok(!record.safeParse(template).success)
  row.onboarding.start = '2026-01-01'
  row.onboarding.stage = 1
  assert.ok(!record.safeParse(row).success)
})
test('extending probation resets only the review tasks and requires a later deadline', () => {
  let plan = initialPlan()
  plan.start = '2026-01-01'
  for (const list of plan.lists)
    for (const task of list) {
      task.done = true
      if (task.access) {
        task.owner = 'manager'
        task.access = { level: 'Member', status: 'Verified', date: plan.start, note: '' }
      }
    }
  for (let i = 0; i < stages.length - 1; i++) plan = advance(plan)
  assert.throws(() => extend(plan, '2026-01-09', '2026-01-08'))
  const extended = extend(plan, '2026-04-01', '2026-03-01')
  assert.equal(extended.stage, 5)
  assert.equal(
    extended.lists
      .slice(0, 5)
      .flat()
      .every((t) => t.done),
    true,
  )
  assert.equal(
    extended.lists[5].some((t) => t.done),
    false,
  )
  assert.equal(due(extended, extended.lists[5][1]), '2026-04-01')
  assert.throws(() => advance(extended))
  assert.equal(advance(plan).stage, 6)
})

test('system access belongs to the profile and requires a verified grant or a reasoned exception', () => {
  const row = draftItem('person')
  const manager = draftItem('person')
  const plan = initialPlan()
  const system = plan.lists[1][0]
  system.owner = manager.id
  system.access = { level: 'Member', status: 'Granted', date: '', note: '' }
  const existing = withSystems(row, [system])
  assert.equal(existing.onboarding, undefined)
  assert.ok(record.safeParse({ ...existing, title: 'Name' }).success)
  assert.throws(() => validate(existing, []), /owner/)
  const enrolling = planFor(existing)
  enrolling.stage = 1
  enrolling.start = '2026-01-01'
  enrolling.lists[0].forEach((t) => (t.done = true))
  assert.equal(canAdvance(enrolling), false)
  system.done = true
  assert.equal(canAdvance(enrolling), false)
  system.access.status = 'Not required'
  system.access.date = enrolling.start
  assert.equal(canAdvance(enrolling), false)
  system.access.note = 'No repositories assigned'
  assert.equal(canAdvance(enrolling), true)
  const member = { ...row, onboarding: advance(enrolling) }
  assert.deepEqual(systemsFor(member), [system])
  assert.ok(!record.safeParse({ ...member, title: 'Name', systemAccess: [system] }).success)
  const reopened = withSystems(member, [
    { ...system, done: false, access: { ...system.access, status: 'Pending', date: '' } },
  ])
  validate(reopened, [manager])
  assert.equal(reopened.onboarding.stage, 2)
  assert.equal(systemsFor(reopened)[0].done, false)
})

test('access integrations restrict destinations, roles and account links to a single person', () => {
  const row = { ...draftItem('person'), title: 'New hire', onboarding: initialPlan() }
  const system = row.onboarding.lists[1][2]
  for (const [provider, target, account, level] of [
    ['GitHub', 'example/readers', 'octo', 'Member'],
    ['GitLab', '123', '45', 'Developer'],
    ['Slack', 'C12345678', 'U12345678', 'Member'],
  ]) {
    const binding = { provider, target, account }
    system.access = { binding, level, status: 'Pending', note: '', date: '' }
    assert.ok(record.safeParse(row).success)
    const position = { ...row, kind: 'position', position: { state: 'Open', seats: 1, skills: '' } }
    assert.equal(record.safeParse(position).success, false)
    binding.account = ''
    assert.ok(record.safeParse(position).success)
    system.access.level = 'Owner'
    assert.equal(record.safeParse(row).success, false)
    system.access.level = level
    binding.target = 'example/../../admin'
    assert.equal(record.safeParse(row).success, false)
  }
})

test('a person can remove their last system without emptying other checklists or position templates', () => {
  const person = { ...draftItem('person'), title: 'Avery', onboarding: initialPlan() }
  const empty = withSystems(person, [])
  assert.ok(record.safeParse(empty).success)
  assert.deepEqual(systemsFor(empty), [])
  assert.equal(systemsFor(person).length, 4)
  assert.ok(
    !record.safeParse({ ...empty, kind: 'position', position: { state: 'Open', seats: 1, skills: [] } })
      .success,
  )
  empty.onboarding.lists[0] = []
  assert.ok(!record.safeParse(empty).success)
})
