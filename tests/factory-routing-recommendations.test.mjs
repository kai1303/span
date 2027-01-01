import { approvalOptions } from '../src/domains/factory/routingApproval.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { modelRecommendations, routingPreview } from '../src/domains/factory/modelRecommendations.ts'
import { exampleMetrics } from '../src/domains/factory/metricsExample.ts'
import { period } from '../src/domains/factory/metrics.ts'

function batch(model, count, tokens, ms = 100, repository = 'span') {
  return Array.from({ length: count }, (_, i) => ({
    id: repository + model + i,
    stage: 'approved',
    repository,
    check: 'auto',
    specKit: true,
    factoryProfile: { name: 'fast' },
    repairs: [],
    turns: [
      { role: 'coding', attempt: 0, elapsedMs: ms },
      { role: 'testing', automated: true, attempt: 0, passed: true },
      { role: 'review', attempt: 0, passed: true },
    ],
    usage: [{ role: 'coding', model, effort: 'high', tokens, visit: 0, complete: true }],
  }))
}
const get = (rows) => modelRecommendations(rows, 'coding')[0]
test('estimates use original workload weights even when model popularity reverses across repos', () => {
  const sessions = [
    ...batch('big', 8, 100),
    ...batch('big', 4, 400, 100, 'workshop'),
    ...batch('small', 4, 60, 80),
    ...batch('small', 8, 270, 50, 'workshop'),
  ]
  const rec = get(sessions)
  assert.equal(rec.reason, null)
  assert.equal(rec.match.rows.length, 24)
  assert.equal(rec.match.n, 12)
  assert.equal(rec.match.peerCount, 12)
  assert.equal(rec.match.observed.tokens, 2400)
  assert.equal(rec.match.projected.tokens, 1560)
  assert.deepEqual(routingPreview([rec], 50), {
    observed: { tokens: 2400, ms: 1200 },
    projected: { tokens: 1980, ms: 1020 },
    starts: 12,
  })
  assert.deepEqual(routingPreview([rec], 0).projected, { tokens: 2400, ms: 1200 })
})
test('sparse, unmatched and incomplete data never produce savings', () => {
  for (const replace of [
    { check: 'patch' },
    { specKit: false },
    { repository: 'unrelated' },
    { factoryProfile: { name: 'balanced' } },
    { factoryProfile: null },
  ]) {
    const rows = [...batch('big', 10, 100), ...batch('small', 10, 50).map((r) => ({ ...r, ...replace }))]
    assert.ok(get(rows).reason)
    assert.equal(routingPreview([get(rows)], 100).starts, 0)
  }
  for (const mutate of [
    (r) => (r.usage[0].complete = false),
    (r) => (r.turns[0].elapsedMs = null),
    (r) => (r.turns[1].passed = null),
    (r) => (r.turns[1].implementationVisit = 0),
    (r) => (r.usage[0].effort = null),
    (r) => r.usage.push({ ...r.usage[0], visit: null }),
  ]) {
    const rows = [...batch('big', 10, 100), ...batch('small', 10, 50)]
    mutate(rows.at(-1))
    assert.ok(get(rows).reason)
  }
})
test('slow, low-quality or negligible improvements stay out of the simulation', () => {
  for (const [reason, change] of [
    ['Lower test pass rate', (r) => (r.turns[1].passed = false)],
    ['Lower first-pass rate', (r) => (r.repairs = ['verifying'])],
    ['Longer work time', (r) => (r.turns[0].elapsedMs = 200)],
    ['Under 5% token savings', (r) => (r.usage[0].tokens = 99)],
  ]) {
    const rows = [...batch('big', 10, 100), ...batch('small', 10, 99)]
    change(rows.at(-1))
    const item = get(rows)
    assert.equal(item.reason, reason)
    assert.equal(routingPreview([item], 100).starts, 0)
  }
})
test('a failed delivery leaves the recorded review intact but blocks the delivery suggestion', () => {
  const rows = [...batch('big', 10, 100), ...batch('small', 10, 50)]
  rows.at(-1).stage = 'failed'
  for (const row of rows) {
    row.turns.push({ role: 'delivery', elapsedMs: 20, passed: row.stage === 'approved' })
    row.usage.push({ ...row.usage[0], role: 'delivery', visit: 3 })
  }
  assert.equal(get(rows).reason, null)
  assert.equal(get(rows).match.projected.passed, 10)
  assert.equal(modelRecommendations(rows, 'delivery')[0].reason, 'Lower delivery rate')
  rows.at(-1).stage = 'review'
  assert.equal(modelRecommendations(rows, 'delivery')[0].reason, 'Too few matched sessions')
})
test('an escalated retry counts toward the starting route and can remove its savings', () => {
  const rows = [...batch('big', 10, 100), ...batch('small', 10, 50)]
  const row = rows.at(-1)
  row.turns.push({ role: 'coding', attempt: 1, elapsedMs: 0 })
  row.usage.push({ ...row.usage[0], model: 'big', visit: 3, tokens: 490 })
  const rec = get(rows)
  assert.equal(rec.match.projected.tokens, 990)
  assert.equal(rec.reason, 'Under 5% token savings')
})
test('the 90-day example offers a bounded preview without changing a single source session', () => {
  const now = Date.UTC(2027, 0, 1, 12)
  const rows = period(exampleMetrics(now, []), now, 90, 'all'),
    original = structuredClone(rows)
  const items = modelRecommendations(rows)
  assert.equal(items.length, 5)
  assert.equal(items.find((r) => r.role === 'intake').reason, null)
  assert.ok(items.find((r) => r.role === 'coding').reason)
  const all = routingPreview(items, 100),
    quarter = routingPreview(items, 25)
  assert.ok(
    all.starts > 0 && all.projected.tokens < quarter.projected.tokens && all.projected.ms <= all.observed.ms,
  )
  assert.deepEqual(rows, original)
})

test('approval checks the live route, each group and the shared implementation contract', () => {
  const from = { model: 'gpt-6.3-astra', effort: 'high' }
  const to = { model: 'gpt-5.6-luna', effort: 'high' }
  const board = {
    factoryProfiles: { models: { fast: { coding: from, testing: { ...from, effort: 'medium' } } } },
  }
  const make = (repository, n) => [
    ...batch(from.model, n, 100, 100, repository),
    ...batch(to.model, n, 50, 80, repository),
  ]
  const sessions = [...make('one', 12), ...make('small', 6), ...make('two', 12)]
  const items = [get(sessions)]
  assert.equal(items[0].reason, null)
  const options = approvalOptions(items, board, [], 50)
  assert.deepEqual(
    options.map((o) => o.rule.repository),
    ['one', 'two'],
  )
  assert.deepEqual(options[0].rule.route, { from, to })
  assert.equal(options[0].rule.share, 50)
  assert.equal(options[0].comparison.match.n, 12)
  assert.equal(approvalOptions(items, board, [options[0].rule], 25).length, 1)
  board.factoryProfiles.models.fast.testing = from
  assert.deepEqual(approvalOptions(items, board, [], 50), [])
  board.factoryProfiles.models.fast.coding = to
  assert.deepEqual(approvalOptions(items, board, [], 50), [])
})

test('a better aggregate cannot authorize a repository with a lower test pass rate', () => {
  const board = {
    factoryProfiles: {
      models: {
        fast: {
          testing: { model: 'gpt-6.3-astra', effort: 'medium' },
          coding: { model: 'gpt-6.3-astra', effort: 'high' },
        },
      },
    },
  }
  const sessions = ['one', 'two'].flatMap((repo) => [
    ...batch('gpt-6.3-astra', 12, 100, 100, repo),
    ...batch('gpt-5.6-luna', 12, 50, 80, repo),
  ])
  sessions[0].turns[1].passed = false
  sessions.at(-1).turns[1].passed = false
  const rec = get(sessions)
  assert.equal(rec.reason, null)
  assert.deepEqual(
    approvalOptions([rec], board, [], 25).map((o) => o.rule.repository),
    ['one'],
  )
})
