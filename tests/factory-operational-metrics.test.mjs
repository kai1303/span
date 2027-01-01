import assert from 'node:assert/strict'
import test from 'node:test'
import {
  milestones,
  sessionStarts,
  reliability,
  stageRanking,
  latency,
  latencySummary,
  tokenAllocation,
  modelCalls,
} from '../src/domains/factory/operationalMetrics.ts'
const now = new Date(2026, 11, 30, 11).getTime()
const row = (id, turns = [], usage = []) => ({ id, created: now - 1200000, turns, usage })
const turn = (role, elapsedMs, extra = {}) => ({
  role,
  started: now - 900000,
  attempt: 0,
  elapsedMs,
  ...extra,
})
const recorded = row(
  'test',
  [
    turn('coding', 20000),
    turn('testing', 60000, { testPlan: true, passed: true }),
    turn('testing', 120000, { passed: false }),
    turn('testing', 600000, { attempt: 1, passed: true }),
    turn('review', null, { discussion: true }),
    turn('review', null),
  ],
  [
    { role: 'testing', visit: 2, tokens: 100, model: 'Alpha', effort: 'high' },
    { role: 'testing', visit: 3, tokens: 80, model: 'Beta' },
    { role: 'testing', visit: 4, tokens: 4 },
    { role: 'coding', visit: 0, tokens: null },
  ],
)
test('funnel counts sessions once and excludes planning-only testing and local deliveries from PRs', () => {
  const input = [
    row('empty'),
    row('plan', recorded.turns.slice(0, 2)),
    recorded,
    row('local', [turn('delivery', 1)]),
    { ...row('pr'), pr: 2 },
  ]
  assert.deepEqual(
    milestones(input).map((m) => m.rows.length),
    [5, 4, 3, 3, 1],
  )
})
test('reliability counts known check outcomes and retains one session for repeated checks', () => {
  const days = reliability([recorded], now, 7, 'testing')
  assert.equal(days.length, 7)
  assert.deepEqual(
    days.map((d) => d.total),
    [0, 0, 0, 0, 0, 0, 2],
  )
  assert.equal(days.at(-1).passed, 1)
  assert.equal(days.at(-1).rows.size, 1)
  assert.equal(reliability([recorded], now, 7, 'review').at(-1).total, 0)
})
test('ranking counts actual retries, flags partial totals and leaves missing values unknown', () => {
  const rows = [recorded, row('first', [turn('testing', 1)])]
  const checks = stageRanking(rows, now, 7, 'Retries')[2]
  assert.equal(checks.value, 1)
  assert.deepEqual(checks.rows, [recorded])
  assert.equal(stageRanking(rows, now, 7, 'Tokens')[0].value, null)
  assert.equal(stageRanking(rows, now, 7, 'Tokens')[2].partial, true)
  assert.equal(stageRanking(rows, now, 7, 'Time')[2].value, 780001)
})
test('duration bins retain threshold boundaries and exclude missing timings and planning', () => {
  const result = latency([recorded], now, 30, 'all')
  assert.equal(result.missing, 1)
  assert.deepEqual(result.columns.at(-1).counts, [1, 0, 1, 0, 1])
  const summary = latencySummary(result.columns.at(-1).samples)
  assert.deepEqual(summary, { p50: 120000, p95: 600000, total: 3, slow: 1, rows: [recorded] })
  assert.equal(latencySummary([]).p95, null)
  assert.equal(latency([recorded], now, 90, 'testing').columns.length, 13)
})
test('model and token charts keep unlinked and unknown calls separate from repeated work', () => {
  const calls = modelCalls([recorded])
  assert.equal(calls.length, 4)
  assert.equal(calls[2].model, 'Unknown')
  assert.equal(calls[1].effort, 'Unknown')
  const stages = tokenAllocation([recorded])
  assert.equal(stages[0].total, null)
  assert.deepEqual(stages[2].values, { other: 100, retry: 80, unlinked: 4 })
  assert.equal(stages[2].total, 184)
  assert.deepEqual([...stages[2].sessions.retry], [recorded])
})

test('example visits and completed deliveries never exceed the dashboard clock', async () => {
  const { exampleMetrics } = await import('../src/domains/factory/metricsExample.ts')
  const rows = exampleMetrics(now, [{ id: 'just-saved', created: now, stage: 'approved' }])
  for (const r of rows) {
    assert.ok(r.turns.every((t) => t.started >= r.created && t.started + t.elapsedMs <= now))
    if (r.deliveredAt != null) assert.ok(r.deliveredAt <= now)
  }
})

test('activity and progression share local day boundaries, including partial weeks and empty days', () => {
  const at = (id, date) => ({ ...row(id), created: new Date(2026, 11, date).getTime() })
  const rows = [
    at('before', 0),
    at('first', 1),
    { ...at('weekend', 6), pr: 2 },
    at('monday', 7),
    recorded,
    { ...row('future'), created: now + 1 },
  ]
  const { dates, weeks, cohorts } = sessionStarts(rows, now, 30)
  assert.equal(dates.length, 30)
  assert.deepEqual(
    weeks.map((w) => w.length),
    [6, 7, 7, 7, 3],
  )
  assert.deepEqual(
    weeks.flatMap((w) => w.flatMap((d) => d.rows.map((r) => r.id))),
    ['first', 'weekend', 'monday', 'test'],
  )
  assert.deepEqual(
    cohorts.map((g) => g.steps.map((s) => s.rows.length)),
    [
      [2, 1, 1, 1, 1],
      [1, 0, 0, 0, 0],
      [0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0],
      [1, 1, 1, 1, 0],
    ],
  )
  assert.equal(cohorts[0].steps[4].rows[0].id, 'weekend')
  assert.equal(sessionStarts(rows, now, 7).cohorts.length, 7)
  assert.equal(sessionStarts(rows, now, 90).weeks.flat().length, 90)
})

test('attempt points retain session, stage, time and attempt number and exclude unusable durations', () => {
  const row = {
    ...recorded,
    turns: [
      { role: 'coding', attempt: 2, started: now, elapsedMs: 0 },
      { role: 'coding', attempt: 3, started: now, elapsedMs: NaN },
      { role: 'coding', attempt: 4, started: now, elapsedMs: Infinity },
      { role: 'testing', attempt: 2, started: now, elapsedMs: 2000 },
    ],
  }
  const data = latency([row], now, 7, 'coding')
  assert.equal(data.missing, 2)
  assert.deepEqual(
    data.columns.flatMap((c) => c.samples),
    [{ row, ms: 0, started: now, role: 'coding', attempt: 2 }],
  )
})
