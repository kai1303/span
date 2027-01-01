import test from 'node:test'
import assert from 'node:assert/strict'
import {
  modelPoint,
  periodInsights,
  prCost,
  stageSessions,
  utilization,
} from '../src/domains/factory/efficiency.ts'
import { exampleMetrics } from '../src/domains/factory/metricsExample.ts'
import { tokenForecast } from '../src/domains/factory/tokenBudget.ts'
import { modelTraffic, routeSummary } from '../src/domains/factory/modelTraffic.ts'

const turn = { role: 'coding', attempt: 0, started: 10, elapsedMs: 40 }
const receipt = { role: 'coding', visit: 0, complete: true, tokens: 100, model: 'astra', effort: 'high' }
const row = {
  stage: 'approved',
  pr: 5,
  turns: [turn],
  usage: [receipt],
  created: 0,
  deliveredAt: 100,
  timing: { queueMs: 10, waitMs: 15 },
}

test('PR spend excludes incomplete receipts, undelivered work and approvals with no PR', () => {
  const result = prCost([
    row,
    { ...row, pr: null },
    { ...row, stage: 'review' },
    { ...row, usage: [] },
    { ...row, usage: [{ ...receipt, complete: false }] },
  ])
  assert.deepEqual(result, { eligible: 3, average: 100, samples: [{ row, tokens: 100 }] })
  assert.equal(prCost([]).average, null)
})
test('utilization counts overlapping workers once, including repairs, and keeps gaps separate', () => {
  const result = utilization([
    {
      ...row,
      turns: [
        turn,
        { ...turn, started: 40, attempt: 1, elapsedMs: 30 },
        { ...turn, role: 'testing', started: 35 },
      ],
    },
    { ...row, timing: null },
  ])
  assert.equal(result.count, 1)
  assert.equal(result.active, 65)
  assert.deepEqual(
    result.data.map((d) => d.value),
    [35, 30, 15, 10, 10],
  )
  assert.equal(utilization([{ ...row, timing: { queueMs: 10, waitMs: 99 } }]).active, null)
})
test('scatter uses one common set of measured sessions and includes recovered reviews', () => {
  const recovered = { row, passed: false, ms: 120, tokens: 30 }
  const failure = { row: { ...row, stage: 'failed' }, passed: null, ms: 80, tokens: 70 }
  const samples = [
    recovered,
    failure,
    { ...recovered, tokens: null },
    { ...failure, ms: null },
    { ...recovered, passed: null },
  ]
  assert.deepEqual(modelPoint({ samples }), { tokens: 50, ms: 100, success: 50, rows: [row, failure.row] })
  assert.equal(modelPoint({ samples: [] }), null)
})
test('stage filtering excludes prep and discussion. Route summaries count each session and receipt once', () => {
  const retry = {
    ...row,
    turns: [
      turn,
      { ...turn, attempt: 1, implementationVisit: 0 },
      { ...turn, role: 'testing', testPlan: true },
    ],
  }
  const failed = { ...row, stage: 'failed', turns: [turn, { ...turn, role: 'testing', discussion: true }] }
  const rows = [retry, failed]
  assert.deepEqual(stageSessions(rows, 'testing'), [])
  assert.deepEqual(stageSessions(rows, 'coding'), rows)
  assert.equal(modelTraffic(rows, 'Calls', 'testing').routes.length, 0)
  const { routes } = modelTraffic([retry, { ...failed, usage: [{ ...receipt }] }], 'Time', 'coding')
  assert.equal(routeSummary(routes), '2 sessions · 50% with retries · 1 failed · 200 tokens')
})
test('forecast simulation is repeatable, scales with pace and ignores the partial day', () => {
  const budget = {
    measured: true,
    points: [1, 2, 4, 2, 10, 60, 10000].map((daily) => ({ daily, values: [daily] })),
  }
  const run = (pace) => tokenForecast(budget, '2026-12-31', null, pace).projection
  assert.deepEqual(run(100), run(100))
  const last = run(100).at(-1)
  assert.ok(last.low < last.value && last.high > last.value && last.high < 420)
  assert.equal(run(125).at(-1).high, Math.round(last.high * 1.25))
})
test('period insights compare measured samples and link to sessions above the old baseline', () => {
  const high = { ...row, usage: [{ ...receipt, tokens: 150 }], turns: [{ ...turn, elapsedMs: 150 }] }
  const before = Array(20).fill(row)
  assert.deepEqual(periodInsights([high], before), [])
  assert.deepEqual(periodInsights(before, before), [])
  const insights = periodInsights([...Array(19).fill(high), row], before)
  assert.equal(insights.length, 2)
  assert.ok(insights.every((i) => i.matches.length === 19 && !i.matches.includes(row)))
})
test('example sessions stay consistent across renders and contain timing variation and outliers', () => {
  const now = Date.UTC(2026, 11, 31)
  const rows = exampleMetrics(now, [])
  assert.deepEqual(rows, exampleMetrics(now, []))
  const times = rows
    .flatMap((s) => s.turns.filter((t) => t.role === 'coding').map((t) => t.elapsedMs))
    .sort((a, b) => a - b)
  assert.ok(new Set(times).size > 300 && times.at(-1) > times[Math.floor(times.length / 2)] * 3)
})
