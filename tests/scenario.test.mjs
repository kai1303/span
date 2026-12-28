import assert from 'node:assert/strict'
import { test } from 'node:test'
import { moveDay } from '../src/design-system/dates.ts'
import { baseline, simulate } from '../src/domains/delivery/simulation.ts'
import { scenarioSample } from './scenario-fixture.mjs'
import { item, proof } from './graph-retrieval-fixture.mjs'
import { scenarioEdges } from '../src/domains/workspace/scenarioEvidence.ts'
import { visibleKnowledge } from '../src/domains/workspace/knowledgeMap.ts'
import { outcomes } from '../src/domains/workspace/actionOutcomes.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { evidence } from '../src/shell/agentEvidence.ts'
const today = '2026-12-28'
const day = (n) => moveDay(today, n)
const items = scenarioSample(today)
const draft = baseline(items[0])
const preview = (patch, edges = [], records = items) =>
  simulate(records, edges, { ...draft, ...patch }, today)
test('extending the promise does not speed up work and can push out dependent commitments', () => {
  const { before, after, affected } = preview({ target: day(16) })
  assert.equal(before.own.late, 7)
  assert.equal(after.own.late, 0)
  assert.equal(after.own.finish, before.own.finish)
  assert.equal(after.gap, 0)
  assert.equal(affected.find((p) => p.id === 'guide').before.late, 1)
  assert.equal(affected.find((p) => p.id === 'guide').after.late, 4)
})
test('combined scope, dependency and deadline edits use parallel work and same-day handoffs without mutating inputs', () => {
  const before = structuredClone(items)
  const reduced = preview({ defer: ['work0', 'work1'] })
  assert.equal(reduced.after.own.finish, day(6))
  assert.equal(reduced.after.own.late, 0)
  assert.equal(reduced.after.gap, 0)
  assert.equal(preview({ include: ['backlog'] }).after.own.finish, day(17))
  const all = preview({ target: day(13), defer: ['work0'], include: ['backlog'], add: ['ledger'] })
  assert.equal(all.edits.length, 4)
  assert.equal(all.after.own.finish, day(18))
  assert.equal(all.after.own.late, 5)
  assert.equal(all.after.own.driver, 'Ledger upgrade')
  assert.equal(all.affected.find((p) => p.id === 'store').after.late, 7)
  assert.deepEqual(items, before)
  assert.deepEqual(
    preview({ target: day(4) }).shifted.map((r) => r.id),
    ['work0'],
  )
})
test('thin history still supports known dependency constraints and removing a saved link leaves approved evidence intact', () => {
  const store = items.find((r) => r.id === 'store')
  const plan = { ...baseline(store), remove: ['depends'] }
  const one = simulate(items, [], plan, today)
  assert.equal(one.before.own.late, 2)
  assert.equal(one.after.own.finish, undefined)
  assert.equal(one.after.own.late, undefined)
  const graph = simulate(items, [['store', 'rollout']], plan, today)
  assert.equal(graph.after.own.late, 2)
})
test('simulation ignores unapproved, stale, future, unresolved and private edges', () => {
  const rows = visibleKnowledge([
    ...items,
    item('growth', 'private', 'Private'),
    item('project', 'hidden', 'Secret', { sourceId: 'private' }),
  ])
  const link = proof('a', 'Checkout migration', 'project', 'depends on', 'Ledger upgrade', 'project', {
    pattern: undefined,
    relation: 'dependsOn',
    subjectId: 'rollout',
    objectId: 'ledger',
  })
  const invalid = [
    { conflict: true },
    { approved: false },
    { superseded: true },
    { validUntil: today },
    { validFrom: day(1) },
    { objectId: undefined },
    { objectId: 'hidden' },
  ].map((p) => ({ ...link, ...p }))
  assert.deepEqual(scenarioEdges(rows, invalid, today), [])
  assert.deepEqual(scenarioEdges(rows, [link, link], today), [['rollout', 'ledger']])
})
test('cyclic and stale plans fail closed', () => {
  assert.throws(() => preview({ add: ['store'] }), /Circular/)
  assert.throws(() => preview({ add: ['ledger'] }, [['ledger', 'store']]), /Circular/)
  assert.throws(() => preview({ target: '2027-02-30' }), /valid deadline/)
  assert.throws(() => preview({ defer: ['done0'] }), /no longer available/)
  assert.throws(() => preview({ include: ['backlog', 'backlog'] }), /once/)
})
test('agent receives bounded read-only simulation evidence for named changes and declines ambiguous names', () => {
  const source = {
    today,
    items,
    page: readRoute('#/home').page,
    role: 'em',
    briefing: { missing: [], changes: [] },
  }
  const ask = (question, extra = {}) => evidence({ ...source, ...extra }, question).summary.simulation
  const deadline = ask('What if we extend Checkout migration by a week?')
  assert.equal(deadline.current.daysLate, 7)
  assert.equal(deadline.proposed.daysLate, 0)
  assert.equal(deadline.requiresApproval, true)
  assert.equal(ask('What if we defer Migration batch 1 from Checkout migration?').proposed.daysLate, 4)
  assert.equal(ask('What if Checkout migration depends on Ledger upgrade?').proposed.daysLate, 12)
  assert.equal(
    ask('What if Store launch no longer depends on Checkout migration?').proposed.daysLate,
    undefined,
  )
  assert.ok(
    ask('What if we extend Checkout migration by 7 days?', { items: [...items, { ...items[0], id: 'twin' }] })
      .unavailable,
  )
  assert.ok(
    ask('What if we extend Checkout migration by 7 days?', {
      briefing: { missing: ['graph evidence'], changes: [] },
    }).unavailable,
  )
})
test('action history re-evaluates dependency risk and disables undo when one member changed', () => {
  const project = items.find((r) => r.id === 'store')
  const action = {
    id: 1,
    record: 'store',
    key: 'Risk/test',
    field: 'scenario',
    updated: project.updated,
    before: [{ id: 'depends', updated: 0 }],
  }
  const checks = { matches: new Map(), claims: [], dependencies: [] }
  const [entry] = outcomes(items, [action], today, 1, checks)
  assert.equal(entry.state, 'Follow up')
  assert.equal(entry.canUndo, true)
  const updated = items.map((r) => (r.id === 'depends' ? { ...r, status: 'Canceled', updated: 2 } : r))
  const [clear] = outcomes(updated, [action], today, 1, checks)
  assert.equal(clear.canUndo, false)
  assert.equal(clear.state, 'Monitoring')
  assert.equal(
    outcomes(updated, [action], today, 1, { ...checks, dependencies: [['store', 'rollout']] })[0].state,
    'Follow up',
  )
})
