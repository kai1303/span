import test from 'node:test'
import assert from 'node:assert/strict'
import { item, proof } from './graph-retrieval-fixture.mjs'
import { dailyBriefing } from '../src/domains/workspace/home/briefingSignals.ts'
import { knowledgeMap } from '../src/domains/workspace/knowledgeMap.ts'
import { knowledgeQuality } from '../src/domains/workspace/qualityChecks.ts'
import { followupId, followupKey, recommend } from '../src/domains/workspace/recommendations.ts'
import { verifyRecommendation } from '../src/domains/workspace/verifyRecommendation.ts'
import { defaultChoice, operation, compareEntries } from '../src/domains/workspace/recommendationActions.ts'

const today = '2026-12-31'
const project = item('project', 'p', 'Checkout', { team: true, owner: 'leo' })
const items = [
  project,
  item('person', 'leo', 'Leo'),
  item('person', 'maya', 'Maya'),
  item('risk', 'r', 'Certification', { category: 'Dependency', projectId: 'p', owner: 'maya' }),
  item('commitment', 'a', 'Launch', { target: '2027-01-02' }),
  item('commitment', 'b', 'Report', { target: '2026-12-22' }),
  item('commitment', 'c', 'Deliver', { target: today }),
  item('decision', 'd', 'Enable retries', { status: 'Completed' }),
  item('decision', 'e', 'Disable retries', { status: 'Completed' }),
]
const change = { id: 'p', before: 'maya', after: 'leo', at: new Date(2026, 11, 31, 9).getTime() }
const signals = (rows, claims = [], history = []) =>
  dailyBriefing(rows, today, claims, history).flatMap((g) => g.items)
const find = (id) => signals(items, [], [change]).find((f) => f.id === id)
const now = new Date(today + 'T08:00')
const run = (f, edits = {}, rows = items) => {
  const plan = recommend(f, today, rows)
  return operation(plan, { ...defaultChoice(plan, rows, now), ...edits }, rows, now, 'test-followup')
}

test('risk and commitment approvals only change the reviewed date', () => {
  const before = structuredClone(items)
  const risk = find('Risk:r')
  assert.deepEqual(run(risk), { kind: 'update', row: risk.records[0], patch: { target: today } })
  const late = find('Commitment:b')
  assert.deepEqual(run(late).patch, { target: '2027-01-01' })
  assert.deepEqual(run(late, { day: '2027-01-10' }).patch, { target: '2027-01-10' })
  for (const day of ['', '2026-12-22', '2027-02-30']) assert.throws(() => run(late, { day }))
  assert.deepEqual(before, items)
})

test('handoffs use a free local slot and never send invitations or create tasks', async () => {
  const handoff = find('Ownership:p')
  const busy = [
    ...items,
    item('meeting', 'stand', 'Stand up', { start: today, time: '09:00', minutes: 30 }),
    item('issue', 'focus', 'Focus', { focusDate: today, focusTime: '09:30', minutes: 45 }),
  ]
  const action = run(handoff, {}, busy)
  assert.equal(action.kind, 'create')
  assert.equal(action.row.kind, 'meeting')
  assert.equal(action.row.time, '10:15')
  assert.equal(action.row.sourceId, 'p')
  assert.equal(action.row.people, undefined)
  assert.throws(() => run(handoff, { time: '09:15' }, busy), /free time/)
  assert.throws(() => run(handoff, { time: '07:59' }, busy), /free time/)
  assert.throws(() => run(handoff, {}, [...busy, action.row]), /already/)
  assert.notEqual(followupKey(handoff), followupKey({ ...handoff, day: '2027-01-01' }))
  assert.equal(
    await followupId(followupKey(handoff)),
    await followupId(followupKey({ ...handoff, title: 'Renamed' })),
  )
  assert.equal(run(find('Commitment:a')).row.start, '2027-01-01')
  assert.equal(run(find('Commitment:c')).row.start, today)
  const due = recommend(find('Commitment:c'), today, items)
  assert.equal(defaultChoice(due, items, new Date(today + 'T21:01')).time, '21:15')
  assert.throws(() => run(find('Commitment:c'), { day: '2027-01-01' }), /commitment date/)
})
test('an unassigned record and a decision conflict require explicit choices within the finding', () => {
  const removed = signals(
    [{ ...project, owner: '' }, ...items.slice(1)],
    [],
    [{ ...change, after: '' }],
  ).find((f) => f.category === 'Ownership')
  assert.throws(() => run(removed), /owner/)
  assert.throws(() => run(removed, { selected: 'p' }), /owner/)
  assert.deepEqual(run(removed, { selected: 'maya' }).patch, { owner: 'maya' })
  const conflict = signals(items).find((f) => f.category === 'Decision')
  assert.throws(() => run(conflict), /decision/)
  assert.throws(() => run(conflict, { selected: 'p' }), /decision/)
  const result = run(conflict, { selected: 'd' })
  assert.equal(result.row.id, 'd')
  assert.deepEqual(result.patch, { status: 'Canceled' })
})
const blocker = proof('one', 'Search', 'project', 'blocked by', 'Checkout', 'project', {
  relation: 'blockedBy',
  pattern: undefined,
  objectId: 'p',
  quote: 'Private evidence',
})
test('with no saved subject, never copy the blocker’s owner, project or private quote', () => {
  const signal = signals(items, [blocker]).find((f) => f.claims.length)
  const risk = run(signal).row
  assert.equal(risk.kind, 'risk')
  assert.equal(risk.owner, undefined)
  assert.equal(risk.projectId, '')
  assert.equal(risk.sourceId, 'p')
  assert.doesNotMatch(JSON.stringify(risk), /Private evidence/)
})

test('approval requires current, unchanged graph evidence and a successful history check for handoffs', async (t) => {
  let claims = [blocker]
  let unavailable = false
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.method ?? 'GET', 'GET')
    return Response.json(url.endsWith('timeline') ? claims : [change], { status: unavailable ? 503 : 200 })
  })
  const check = (f) => verifyRecommendation('/personal', f, items, today, new AbortController().signal)
  const signal = signals(items, claims).find((f) => f.claims.length)
  await check(signal)
  await check(find('Ownership:p'))
  claims = [{ ...blocker, quote: 'Revised source' }]
  await assert.rejects(check(signal), /changed/)
  claims = []
  await assert.rejects(check(signal), /changed/)
  unavailable = true
  await assert.rejects(check(signal), /verify/)
  await assert.rejects(check(find('Ownership:p')), /verify/)
  await check(find('Risk:r'))
})

test('quality recommendations cover all checks, with stale ownership blocked when a maintainer appears', async (t) => {
  const rows = [
    item('project', 'p', 'Checkout'),
    item('project', 'q', 'Checkout'),
    item('person', 'leo', 'Leo'),
  ]
  const claims = [
    proof('1', 'Platform Team', 'team', 'maintains', 'Search API', 'api'),
    proof('2', 'Platform Team', 'team', 'is part of', 'Payments', 'department', {
      conflict: true,
      approved: false,
    }),
  ]
  const report = knowledgeQuality(knowledgeMap(rows, claims), claims, today)
  const actions = Object.fromEntries(report.issues.map((f) => [f.check, recommend(f, today, rows).steps]))
  assert.match(actions.Conflicts, /source/)
  assert.match(actions.Duplicates, /identifiers/)
  assert.match(actions.Ownership, /maintainer/)
  assert.match(actions.Age, /outdated/)
  const conflict = report.issues.find((f) => f.check === 'Conflicts')
  assert.throws(() => run(conflict, { selected: '1' }, rows), /claim/)
  assert.deepEqual(run(conflict, { selected: '2' }, rows), { kind: 'dismiss', id: '2' })
  const duplicate = report.issues.find((f) => f.check === 'Duplicates')
  assert.deepEqual(run(duplicate, {}, rows), { kind: 'compare' })
  const linked = rows.map((r) => (r.kind === 'project' ? { ...r, owner: 'leo' } : r))
  const comparison = compareEntries(knowledgeMap(linked, claims), ['p', 'q'])
  assert.ok(comparison.every((r) => r.connections.includes('Owner · Leo · Shared')))
  const gap = report.issues.find((f) => f.id === 'owner:p')
  t.mock.method(globalThis, 'fetch', async () => Response.json({ knowledge: { claims } }))
  const check = () => verifyRecommendation('/personal', gap, rows, today, new AbortController().signal)
  await check()
  claims.push(
    proof('3', 'Checkout', 'project', 'owned by', 'Leo', 'person', {
      relation: 'ownedBy',
      pattern: undefined,
      subjectId: 'p',
      objectId: 'leo',
    }),
  )
  await assert.rejects(check(), /changed/)
})
