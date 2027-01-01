import test from 'node:test'
import assert from 'node:assert/strict'
import { dayOffset, period, summarize } from '../src/domains/factory/metrics.ts'
import { headlineTrends, headlineValues } from '../src/domains/factory/headlineTrends.ts'
import { exampleMetrics } from '../src/domains/factory/metricsExample.ts'

const now = new Date(2026, 11, 31, 10).getTime()
test('Overview charts cover the same start dates and PRs as the selected period', () => {
  const all = exampleMetrics(now, [])
  for (const [days, count] of [
    [7, 7],
    [30, 10],
    [90, 13],
  ]) {
    const rows = period(all, now, days, 'all')
    const trend = headlineTrends(rows, now, days, 'Overview')
    assert.equal(trend.length, count)
    assert.equal(
      trend.reduce((sum, d) => sum + d.prs, 0),
      summarize(rows).prs,
    )
    assert.match(trend.at(-1).label, /31/)
  }
})
test('Overview separates missing observations from zeroes and measures by start date', () => {
  const created = dayOffset(now, -1)
  const row = {
    stage: 'approved',
    pr: '1',
    usage: [],
    created,
    deliveredAt: now,
    repairs: ['testing'],
    turns: [{ role: 'review', passed: true }],
  }
  const trend = headlineTrends([row, { ...row, pr: '2', deliveredAt: null, repairs: [] }], now, 7, 'Overview')
  assert.equal(trend[5].prs, 2)
  assert.equal(trend[5].cycle, now - created)
  assert.equal(trend[5].first, 50)
  assert.equal(trend[6].prs, 0)
  assert.equal(trend[6].cycle, null)
  assert.equal(trend[6].first, null)
})

test('Filtered headline counts match the tab totals for every reporting period', () => {
  const all = exampleMetrics(now, [])
  for (const days of [7, 30, 90]) {
    for (const repo of new Set(['all', ...all.map((r) => r.repository)])) {
      const rows = period(all, now, days, repo)
      const totals = headlineValues(rows, now, 'Models')
      const trend = headlineTrends(rows, now, days, 'Models')
      for (const key of [
        'auto',
        'high',
        'unknown',
        'prs',
        'passed',
        'reviewed',
        'failed',
        'repairs',
        'input',
        'uncached',
        'tokens',
      ]) {
        assert.equal(
          trend.reduce((sum, b) => sum + (b[key] ?? 0), 0),
          totals[key] ?? 0,
          key,
        )
      }
      assert.ok(trend.every((b) => b.passed <= b.reviewed))
    }
  }
})
