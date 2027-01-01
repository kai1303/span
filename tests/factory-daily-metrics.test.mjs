import test from 'node:test'
import assert from 'node:assert/strict'
import { dailyMetrics, usageTrends } from '../src/domains/factory/dailyMetrics.ts'
import { exampleMetrics } from '../src/domains/factory/metricsExample.ts'

const now = new Date(2026, 11, 31, 10).getTime()
const midnight = new Date(2026, 11, 31).getTime()
const row = (id, fields = {}) => ({
  id,
  stage: 'review',
  repository: 'span',
  created: midnight - 10000,
  turns: [],
  usage: [],
  ...fields,
})
const visit = (role, started, attempt, elapsedMs, extra) => ({ role, started, attempt, elapsedMs, ...extra })

test('rework counts only repeated stages on their local start date, including earlier sessions', () => {
  const turns = [
    visit('coding', midnight - 6000, 0, 3000),
    visit('coding', midnight - 500, 1, 1200),
    visit('review', midnight, 1, 450),
    visit('coding', midnight, 2, 1300),
    visit('review', midnight, 2, 400),
    visit('coding', midnight, 2, 980, { discussion: true }),
    visit('review', midnight, 3, null),
    visit('coding', now + 1, 3, 200),
  ]
  const rows = [
    row('a', { turns }),
    row('b', { turns, repository: 'other' }),
    row('c', { turns, stage: 'discarded' }),
  ]
  const result = dailyMetrics(rows, now, 1, 'span', 'Rework time')
  assert.equal(result.value, 1700)
  assert.equal(result.partial, true)
  assert.equal(result.calendar[0].entries.length, 1)
  assert.equal(result.calendar[0].date, '2026-12-31')
  assert.equal(dailyMetrics(rows, now, 2, 'all', 'Rework time').value, 5800)
})

test('tokens use matching visits, flag missing amounts and exclude unlinked receipts', () => {
  const input = row('a', {
    turns: [
      visit('coding', midnight - 1, 0, 300),
      visit('review', midnight, 0, 300),
      visit('testing', now, 0, 300, { automated: true }),
    ],
    usage: [
      { role: 'review', visit: 1, tokens: 700 },
      { role: 'review', visit: 1, tokens: 300, complete: false },
      { role: 'coding', visit: 1, tokens: 900 },
      { role: 'review', tokens: 500 },
    ],
  })
  const result = dailyMetrics([input], now, 7, 'all', 'Token consumption')
  assert.equal(result.value, 1000)
  assert.equal(result.unplaced, true)
  assert.deepEqual(
    result.calendar.map((d) => [d.value, d.partial]),
    [
      [null, true],
      [1000, true],
    ],
  )
  const [tokens] = usageTrends([input], now, 7, 'all')
  assert.deepEqual(tokens.current.values.slice(-3), [0, null, 1000])
  assert.equal(tokens.current.range(5, 5).value, null)
  assert.equal(tokens.current.range(5, 6).partial, true)
  assert.deepEqual(tokens.current.range(5, 6).sessions, [input])
})

test('cycle time averages actual PRs by creation day and weights each PR equally across the period', () => {
  const delivered = (id, deliveredAt, elapsed) =>
    row(id, { pr: 3, deliveredAt, created: deliveredAt - elapsed })
  const rows = [
    delivered('a', midnight, 300),
    delivered('b', midnight + 1, 500),
    delivered('c', midnight - 1, 100),
    row('d', { deliveredAt: now }),
    row('e', { pr: 5 }),
  ]
  const result = dailyMetrics(rows, now, 7, 'all', 'Cycle time')
  assert.equal(result.value, 300)
  assert.deepEqual(
    result.calendar.map((d) => d.value),
    [400, 100],
  )
  assert.equal(result.unplaced, true)
  assert.equal(dailyMetrics([row('f')], now, 7, 'all', 'Cycle time').value, null)
})

test('previous and selected windows align local dates and weight cycle time by PR count', () => {
  const start = new Date(2026, 11, 25).getTime()
  const sample = (id, deliveredAt, elapsed) => row(id, { pr: 4, deliveredAt, created: deliveredAt - elapsed })
  const rows = [
    sample('prior', start - 1, 300),
    sample('first', start, 100),
    sample('second', start + 1000, 200),
    sample('third', midnight, 600),
    sample('future', now + 1, 500),
  ]
  const [tokens, rework, cycle] = usageTrends(rows, now, 7, 'span')
  assert.equal(tokens.current.measured, false)
  assert.equal(rework.current.range(0, 6).value, 0)
  assert.equal(cycle.prior.dates.at(-1), '2026-12-24')
  assert.equal(cycle.current.dates[0], '2026-12-25')
  assert.equal(cycle.prior.range(0, 6).value, 300)
  assert.equal(cycle.current.range(0, 5).value, 150)
  assert.equal(cycle.current.range(0, 6).value, 300)
  assert.equal(cycle.current.range(1, 5).value, null)
  assert.deepEqual(cycle.current.values, [150, null, null, null, null, null, 600])
  assert.equal(cycle.current.range(0, 6).sessions.length, 3)
})

test('offline example supports prior-period comparisons across all three usage charts', () => {
  const rows = exampleMetrics(now, [])
  for (const days of [7, 30, 90]) {
    const charts = usageTrends(rows, now, days, 'all')
    assert.equal(charts.length, 3)
    for (const { current, prior } of charts) {
      assert.equal(current.values.length, days)
      assert.equal(prior.values.length, days)
      assert.ok(current.range(0, days - 1).value > 0)
      assert.ok(prior.range(0, days - 1).value > 0)
    }
  }
})
