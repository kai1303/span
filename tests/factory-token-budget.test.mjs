import test from 'node:test'
import assert from 'node:assert/strict'
import { tokenBudget, tokenForecast } from '../src/domains/factory/tokenBudget.ts'
import { exampleMetrics } from '../src/domains/factory/metricsExample.ts'
import { dailyMetrics, usageTrends } from '../src/domains/factory/dailyMetrics.ts'
import { dayOffset } from '../src/domains/factory/metrics.ts'

function budgetFor(rows, now, days, repo) {
  const [tokens] = usageTrends(rows, now, days, repo)
  return tokenBudget(tokens.current.source, tokens.prior.source, days)
}

const now = new Date(2026, 11, 31, 10).getTime()
const session = (id, stage, turns = []) => ({ id, created: now, repository: 'span', stage, turns, usage: [] })

test('the budget series reconciles with visit-based usage and resets across periods', () => {
  const rows = exampleMetrics(now, [])
  for (const days of [7, 30, 90]) {
    const { points, baseline, measured } = budgetFor(rows, now, days, 'all')
    assert.equal(points.length, days)
    assert.equal(measured, true)
    assert.equal(
      points.reduce((sum, p) => sum + (p.daily ?? 0), 0),
      points.at(-1).values.reduce((a, b) => a + b, 0),
    )
    assert.equal(
      baseline,
      dailyMetrics(rows, dayOffset(now, 1 - days) - 1, days, 'all', 'Token consumption').value,
    )
    assert.equal(
      points.at(-1).values.reduce((a, b) => a + b),
      dailyMetrics(rows, now, days, 'all', 'Token consumption').value,
    )
    assert.ok(points.every((p, i) => p.values.every((n, j) => n >= (points[i - 1]?.values[j] ?? 0))))
  }
})
test('a missing day flags subsequent totals and incomplete prior usage cannot become a budget', () => {
  const start = dayOffset(now, -6)
  const a = {
    ...session('a', 'review'),
    created: start - 1000,
    turns: [
      { role: 'coding', started: start - 1 },
      { role: 'testing', started: start },
      { role: 'review', started: now },
    ],
    usage: [
      { role: 'coding', visit: 0, tokens: 11, complete: false },
      { role: 'testing', visit: 1, tokens: 25 },
    ],
  }
  const other = { ...a, repository: 'other' }
  const { points, baseline } = budgetFor([a, other], now, 7, 'span')
  assert.equal(baseline, null)
  assert.deepEqual(points[0].values, [0, 0, 25, 0, 0])
  assert.equal(points[0].partial, false)
  assert.equal(points[0].daily, 25)
  assert.equal(points[1].daily, null)
  assert.equal(points.at(-1).dailyPartial, true)
  assert.equal(points.at(-1).partial, true)
  assert.equal(budgetFor([other], now, 7, 'span').measured, false)
})

test('the next window uses completed calendar days and the active guide, ignoring today’s spike', () => {
  const budget = {
    measured: true,
    points: [30, null, 60, 1000].map((daily, i) => ({
      daily,
      partial: false,
      values: [[30, 30, 90, 1090][i]],
    })),
  }
  const forecast = tokenForecast(budget, '2026-12-31', 90, 100)
  assert.equal(forecast.rate, 30)
  assert.equal(forecast.crossing, 'Jan 3')
  assert.equal(forecast.total, 120)
  assert.deepEqual(forecast.history, [30, 30, 90, 1090])
  assert.equal(tokenForecast(budget, '2026-12-31', 100, 75).crossing, undefined)
  assert.equal(tokenForecast(budget, '2026-12-31', null, 125).total, 150)
  budget.points[1].partial = true
  assert.equal(tokenForecast(budget, '2026-12-31', 90, 100), null)
  assert.equal(tokenForecast({ measured: false, points: [] }, '2026-12-31', 90, 100), null)
})
