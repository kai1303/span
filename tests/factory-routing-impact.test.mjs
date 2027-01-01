import assert from 'node:assert/strict'
import test from 'node:test'
import { routingImpact } from '../src/domains/factory/routingImpact.ts'
const from = { model: 'gpt-6.3-astra', effort: 'high' },
  to = { ...from, effort: 'medium' }
const rule = {
  role: 'coding',
  profile: 'fast',
  repository: 'example',
  check: 'node',
  specKit: true,
  rolloutId: 'r1',
  share: 50,
  route: { from, to },
}
function groups(n = 10) {
  return Array.from({ length: n + 10 }, (_, i) => {
    const selected = i >= 10
    return {
      id: String(i),
      label: 'Test',
      stage: 'approved',
      repository: 'example',
      check: 'node',
      specKit: true,
      factoryProfile: {
        name: 'fast',
        assignments: { coding: { selected, route: rule.route, rolloutId: 'r1', share: 50 } },
      },
      turns: [
        { role: 'coding', elapsedMs: selected ? 800 : 1000, attempt: 0 },
        { role: 'testing', passed: true },
        { role: 'review', passed: true },
      ],
      usage: [
        { role: 'coding', complete: true, tokens: selected ? 80 : 100, visit: 0, ...(selected ? to : from) },
      ],
      repairs: [],
    }
  })
}
const report = (rows) => routingImpact(rows, [rule])
test('charges retries and first-turn fallback to the assigned group exactly once', () => {
  const rows = groups(12)
  const row = rows.at(-1)
  row.turns.push(
    { role: 'coding', attempt: 1, elapsedMs: 200, routingReason: 'repair' },
    { role: 'coding', attempt: 2, elapsedMs: 100, routingReason: 'previousFallback' },
  )
  row.usage.push(...[3, 4].map((visit) => ({ role: 'coding', complete: true, tokens: 10, visit, ...from })))
  row.repairs = ['verifying']
  rows[10].turns[0].routingReason = 'modelUnavailable'
  Object.assign(rows[10].usage[0], from)
  const {
    tokens,
    ms,
    switched,
    fallback,
    results: [g],
  } = report(rows)
  assert.equal(switched, 12)
  assert.equal(tokens, 220)
  assert.equal(ms, 2100)
  assert.equal(fallback, 2)
  assert.deepEqual(
    g.b.reasons.map((r) => r.name),
    ['Model unavailable', 'Repair'],
  )
  assert.equal(g.b.totalTokens, 980)
  assert.equal(g.action, 'Consider rollback')
})
test('insufficient, legacy, missing and full-rollout samples never invent savings', () => {
  const short = groups(9)
  assert.equal(report(short).tokens, null)
  for (const change of [
    (r) => (r.usage[0].complete = false),
    (r) => (r.turns[0].elapsedMs = null),
    (r) => (r.usage[0].visit = null),
    (r) => (r.usage = []),
  ]) {
    const rows = groups()
    change(rows.at(-1))
    assert.equal(report(rows).tokens, null)
    assert.equal(report(rows).results[0].action, 'Hold')
  }
  const rows = groups().slice(10)
  for (const row of rows) row.factoryProfile.assignments.coding.share = 100
  const g = report(rows).results[0]
  assert.equal(g.b.tokens, 80)
  assert.equal(g.savedMs, null)
  assert.match(g.note, /100%/)
  for (const row of rows) delete row.factoryProfile.assignments
  assert.equal(report(rows).results.length, 0)
})
test('re-approval, rollback and repository changes keep distinct evidence and action targets', () => {
  const rows = groups()
  assert.equal(report(rows).results[0].action, 'Consider increasing')
  assert.equal(routingImpact(rows, []).results[0].action, 'Ended')
  assert.equal(routingImpact(rows, [rule], 'review').results.length, 0)
  const earlier = groups().map((r) => ({ ...r, id: 'old-' + r.id }))
  for (const r of earlier) r.factoryProfile.assignments.coding.rolloutId = 'old'
  const later = groups().map((r) => ({ ...r, id: 'other-' + r.id, repository: 'other' }))
  const { results } = report([...earlier, ...later, ...rows])
  assert.equal(results.length, 3)
  assert.equal(results[0].approved, rule)
  assert.ok(results.slice(1).every((r) => !r.approved))
})
test('shows increased consumption and retains zero measurements', () => {
  const rows = groups()
  rows.at(-1).usage[0].tokens = 400
  rows.at(-1).turns[0].elapsedMs = 0
  const r = report(rows)
  assert.equal(r.tokens, -120)
  assert.equal(r.ms, 2800)
  assert.equal(r.results[0].action, 'Consider rollback')
  rows[0].stage = 'cancelled'
  assert.equal(report(rows).tokens, null)
})
test('a later delivery failure preserves review quality and shared work is not counted twice', () => {
  const rows = groups()
  const row = rows.at(-1)
  row.stage = 'failed'
  row.turns.push({ role: 'delivery', passed: false })
  assert.equal(report(rows).results[0].firstDelta, 0)
  row.turns[1].implementationVisit = 0
  assert.equal(report(rows).tokens, null)
  assert.equal(report(rows).switched, 9)
})
