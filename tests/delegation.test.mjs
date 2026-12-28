import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem, emptyWorkspace, removeItem } from '../src/workspace.ts'
import { validate } from '../src/domains/validate.ts'
import { prepareConversation } from '../src/domains/people/domain.ts'
import { evidenceFor } from '../src/domains/people/growth/queries.ts'
import { reportable } from '../src/domains/insights/privacy.ts'
import { attention } from '../src/domains/workspace/domain.ts'
import { readRoute, routeFor } from '../src/shell/navigation.ts'
import { contributorRoute } from '../src/shell/contributorNavigation.ts'
import { resources } from '../src/domains/resources.ts'

const today = '2026-12-27'
const record = (kind, id, patch = {}) => ({ ...draftItem(kind), title: id, id, ...patch })
const person = record('person', 'Maya')
const task = record('issue', 'Build')
const row = record('delegation', 'Release', {
  owner: 'Maya',
  target: today,
  execution: 'Agent-led',
  autonomy: 'Approval required',
  nextStep: 'Needs my input',
  sourceId: task.id,
})
const retained = record('delegation', 'Triage', {
  execution: 'Human-led',
  autonomy: 'Retained',
  nextStep: 'Consider automation',
})
const closed = { ...row, id: 'old', status: 'Completed' }
const items = [row, person, task, retained, closed]
test('delegations have manager-only navigation and their own REST collection', () => {
  const { page } = readRoute('#/delegation')
  assert.equal(page.kind, 'delegation')
  assert.equal(routeFor(row, page), 'delegation/Release')
  assert.equal(resources.delegation, 'delegations')
  assert.equal(contributorRoute('#/delegation').page.key, 'home')
})
test('only a team member can be accountable and deletion returns ownership to me', () => {
  validate(row, items)
  validate(retained, items)
  for (const patch of [
    { owner: undefined },
    { owner: 'partner' },
    { autonomy: 'Retained' },
    { sourceId: person.id },
    { execution: 'Bot' },
    { nextStep: 'unknown' },
  ])
    assert.throws(() => validate({ ...row, ...patch }, [...items, record('stakeholder', 'partner')]))
  const restored = removeItem({ ...emptyWorkspace, items }, person.id).items[0]
  assert.equal(restored.autonomy, 'Retained')
  assert.equal(restored.owner, undefined)
  assert.equal(restored.nextStep, undefined)
  validate(restored, items)
})
test('open responsibilities surface for the right person and review date without entering public reports', () => {
  const prep = prepareConversation(items, person.id, new Date(today + 'T12:00'))
  assert.deepEqual(prep.responsibilities, [row])
  assert.deepEqual(prepareConversation(items, 'Other', new Date()).responsibilities, [])
  assert.ok(evidenceFor(items, record('growth', 'goal', { people: [person.id] })).includes(row))
  assert.deepEqual(
    attention(items, today).map((a) => a.r),
    [row],
  )
  assert.deepEqual(reportable(items), [task])
})

test('due, retained, input and opportunities stay scoped to active responsibilities', async () => {
  const { tracker } = await import('../src/domains/people/delegation/model.ts')
  const later = { ...row, id: 'later', target: '2027-01-04', nextStep: 'Ready for more' }
  const all = tracker([...items, later], today)
  assert.deepEqual(
    all.views.Active.map((r) => r.item.id),
    ['Release', 'later', 'Triage'],
  )
  assert.deepEqual(
    all.views['Review due'].map((r) => r.item.id),
    ['Release'],
  )
  assert.deepEqual(
    all.views['Needs me'].map((r) => r.item.id),
    ['Release'],
  )
  assert.equal(all.views.Retained.length, 1)
  assert.equal(all.views.Opportunities.length, 2)
  assert.equal(all.views.Closed.length, 1)
  assert.equal(tracker(items, today, 'may', 'Maya', 'Agent-led').views.Active.length, 1)
  assert.equal(tracker(items, today, '', 'Maya', 'Human-led').views.Active.length, 0)
})
test('review records preserve the last owner and outcome, close or move the reminder', async () => {
  const { reviewed } = await import('../src/domains/people/delegation/model.ts')
  const change = { outcome: 'Follow up', target: '2027-01-05', note: 'Check runbook', nextStep: undefined }
  const next = reviewed(row, change, today, 123, 'Maya Chen')
  assert.equal(next.target, change.target)
  assert.equal(next.nextStep, undefined)
  assert.match(next.comments[0].body, /Follow up · Maya Chen/)
  assert.match(next.comments[0].body, /Check runbook/)
  assert.equal(attention([next], today).length, 0)
  assert.throws(() => reviewed(row, { ...change, target: today }, today, 123, 'Maya Chen'))
  const done = reviewed(next, { ...change, outcome: 'Complete' }, today, 124, 'Maya Chen')
  assert.equal(done.comments.length, 2)
  assert.equal(done.status, 'Completed')
  assert.equal(done.target, '')
  assert.equal(row.status, 'Backlog')
})

test('older examples get only valid links and never replace existing records', async () => {
  const { sampleDelegations } = await import('../src/domains/workspace/sample.ts')
  const existing = [record('person', 'maya'), record('issue', 'triage-owner')]
  const samples = sampleDelegations(today, existing)
  assert.ok(samples.some((r) => r.owner === 'maya'))
  assert.ok(samples.some((r) => !r.owner))
  for (const item of samples) {
    assert.equal(item.kind, 'delegation')
    assert.notEqual(item.id, 'triage-owner')
    assert.ok(!item.projectId && !item.sourceId)
    validate(item, existing)
  }
})

test('record input restricts delegation fields and keeps retention consistent', async () => {
  const { record: schema } = await import('../server/input.ts')
  assert.ok(schema.safeParse(row).success)
  assert.ok(schema.safeParse(retained).success)
  assert.ok(!schema.safeParse({ ...task, autonomy: 'Retained' }).success)
  assert.ok(!schema.safeParse({ ...row, execution: undefined }).success)
  assert.ok(!schema.safeParse({ ...row, owner: undefined }).success)
  assert.ok(!schema.safeParse({ ...row, nextStep: 'Ready to delegate' }).success)
})

test('handoff compares active teammates using current scenarios and human hours only', async () => {
  const { handoffPlans, compareOwners } = await import('../src/domains/people/delegation/handoff.ts')
  const plan = {
    start: today,
    weeks: 1,
    buffer: 0,
    team: [{ id: person.id, support: 4 }],
    work: [
      {
        id: task.id,
        owner: person.id,
        reviewer: person.id,
        mode: 'delegated',
        prep: 3,
        verify: 2,
        runtime: 80,
      },
    ],
  }
  const saved = (id, start, updated) => record('report', id, { capacityPlan: { ...plan, start }, updated })
  const records = [
    ...items,
    record('person', 'Leo'),
    record('person', 'Former', { status: 'Completed' }),
    saved('expired', '2026-12-20', 5),
    saved('future', '2027-01-01', 4),
    saved('current', '2026-12-21', 1),
    saved('latest', today, 2),
  ]
  assert.deepEqual(
    handoffPlans(records, today).map((s) => s.id),
    ['latest', 'current', 'future'],
  )
  const { choices, incomplete } = compareOwners(records, retained, plan)
  assert.deepEqual(
    choices.map((r) => r.person.id),
    ['Leo', 'Maya'],
  )
  assert.equal(choices[0].load, undefined)
  assert.equal(choices[1].count, 1)
  assert.equal(choices[1].load.review, 2)
  assert.equal(choices[1].load.remaining, 31)
  assert.equal(incomplete, false)
  assert.equal(compareOwners(records, row).choices.length, 1)
  assert.equal(compareOwners(records, retained).choices[1].load, undefined)
  assert.equal(
    compareOwners(records, retained, { ...plan, work: [{ ...plan.work[0], prep: undefined }] }).incomplete,
    true,
  )
})

test('handoff records who took over, keeps work unchanged and clears the former next step', async () => {
  const { handoff } = await import('../src/domains/people/delegation/handoff.ts')
  const team = [...items, record('person', 'Leo'), record('person', 'Past', { status: 'Completed' })]
  const change = { owner: 'Leo', autonomy: 'Review required', target: '2027-01-03', note: 'Run the drill' }
  const next = handoff(row, team, change, today, 123)
  validate(next, team)
  assert.equal(next.owner, 'Leo')
  assert.equal(next.autonomy, change.autonomy)
  assert.equal(next.target, change.target)
  assert.equal(next.nextStep, undefined)
  assert.equal(next.sourceId, task.id)
  assert.equal(next.execution, row.execution)
  assert.match(next.comments.at(-1).body, /Maya → Leo/)
  assert.match(next.comments.at(-1).body, /Run the drill/)
  assert.equal(row.owner, 'Maya')
  assert.equal(task.owner, undefined)
  const first = handoff(retained, team, change, today, 123)
  assert.match(first.comments[0].body, /Me → Leo/)
  for (const patch of [
    { owner: '' },
    { owner: 'Past' },
    { owner: 'Maya' },
    { target: today },
    { autonomy: 'Retained' },
  ])
    assert.throws(() => handoff(row, team, { ...change, ...patch }, today, 124))
  assert.throws(() => handoff(closed, team, change, today, 125))
})
