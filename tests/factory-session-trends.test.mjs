import test from 'node:test'
import assert from 'node:assert/strict'
import { sessionTrend } from '../src/domains/factory/sessionTrends.ts'
import { exampleMetrics } from '../src/domains/factory/metricsExample.ts'
import { dayOffset, period, summarize } from '../src/domains/factory/metrics.ts'

const now = new Date(2026, 11, 31, 12).getTime()
const session = (offset, fields = {}) => ({
  created: dayOffset(now, offset),
  stage: 'review',
  turns: [],
  usage: [],
  repairs: [],
  ...fields,
})

test('wait trends preserve zeroes, running waits, missing coverage and local day boundaries', () => {
  const active = session(0, { timing: { waitMs: 100, waitingSince: now - 200, queueMs: 0 } })
  const done = session(-2, { timing: { waitMs: 0 } })
  const rows = [active, done, session(0)]
  const previous = [session(-3, { timing: { waitMs: 500 } })]
  const { current, prior } = sessionTrend('Decision wait', rows, previous, now, 3)
  assert.deepEqual(current.values, [0, null, 300])
  assert.deepEqual(prior.values, [null, null, 500])
  assert.equal(current.range(0, 2).value, 150)
  assert.equal(current.range(0, 2).partial, true)
  assert.deepEqual(current.range(2, 2).sessions, [active])
  const queue = sessionTrend('Queue wait', rows, [], now, 3).current
  assert.deepEqual(queue.values, [null, null, 0])
  assert.equal(queue.measured, true)
})

test('cache reuse weights input tokens and excludes output and incomplete receipts', () => {
  function receipt(day, cached, uncached, complete = true) {
    return session(day, {
      usage: [{ tokens: cached + uncached + 100, breakdown: { cached, uncached, output: 100 }, complete }],
    })
  }
  const hits = receipt(-1, 90, 0)
  const miss = receipt(0, 0, 10)
  const { current } = sessionTrend(
    'Cached input',
    [receipt(-2, 0, 0), hits, miss, receipt(0, 900, 0, false)],
    [],
    now,
    3,
  )
  assert.deepEqual(current.values, [null, 100, 0])
  const range = current.range(0, 2)
  assert.equal(range.value, 90)
  assert.equal(range.partial, true)
  assert.deepEqual(range.sessions, [hits, miss])
  assert.equal(current.range(1, 1).partial, false)
})

test('first pass counts only reviewed sessions and weights by reviewed session count', () => {
  const turns = [{ role: 'review', passed: true }]
  const repaired = session(-1, { turns, repairs: ['checking'] })
  const rows = [session(-2), repaired, session(0, { turns }), session(0, { turns })]
  const { current } = sessionTrend('First pass', rows, [], now, 3)
  assert.deepEqual(current.values, [null, 0, 100])
  assert.equal(current.range(0, 2).value, 66.7)
  assert.deepEqual(current.range(1, 1).sessions, [repaired])
})

test('example trend totals agree with both periods of the metrics dashboard', () => {
  const data = exampleMetrics(now, [])
  for (const days of [7, 30, 90]) {
    const rows = period(data, now, days, 'all')
    const previous = period(data, now, days, 'all', true)
    const cache = sessionTrend('Cached input', rows, previous, now, days)
    const quality = sessionTrend('First pass', rows, previous, now, days)
    assert.ok(new Set(cache.current.values).size > 1)
    for (const [key, group] of [
      ['current', rows],
      ['prior', previous],
    ]) {
      const stats = summarize(group)
      assert.equal(cache[key].range(0, days - 1).value, stats.tokens.mix.hit)
      assert.equal(quality[key].range(0, days - 1).value, stats.first.percent)
    }
  }
})
