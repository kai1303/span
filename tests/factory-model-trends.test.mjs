import test from 'node:test'
import assert from 'node:assert/strict'
import { modelRows } from '../src/domains/factory/metricAnalysis.ts'
import { dayOffset, period, roles } from '../src/domains/factory/metrics.ts'
import { exampleMetrics } from '../src/domains/factory/metricsExample.ts'
import { modelRanking, modelUsage, totals } from '../src/domains/factory/modelTrends.ts'

const now = new Date(2026, 11, 31, 12).getTime()
const visit = (role, attempt = 0) => ({ role, attempt, elapsedMs: 1500 })
const call = (visit, tokens, model = 'Astra') => ({
  role: 'coding',
  visit,
  model,
  effort: 'medium',
  complete: true,
  tokens,
})
const sample = (id, offset, fields = {}) => ({
  id,
  created: dayOffset(now, offset),
  stage: 'review',
  repairs: [],
  turns: [visit('coding'), { ...visit('review'), passed: true }],
  usage: [call(0, 100), { ...call(1, 400, 'Luna'), role: 'review' }],
  ...fields,
})

test('model charts charge escalation to one starting cohort, counting each visit once', () => {
  const fixed = sample('fixed', -1, {
    repairs: ['checking'],
    turns: [visit('coding'), visit('coding', 1), { ...visit('review'), passed: true }],
    usage: [call(0, 20), call(0, 30), call(1, 150, 'Luna')],
  })
  const rows = [fixed, sample('clean', 0)]
  const groups = modelRows(rows, 'coding')
  assert.equal(groups.length, 1)
  const rank = (sort) => modelRanking(groups, now, 7, sort)[0]
  assert.equal(rank('Tokens').value, 150)
  assert.equal(rank('Time').value, 2250)
  assert.equal(rank('First pass').value, 50)
  assert.equal(rank('Retries').value, 50)
  assert.deepEqual(rank('Retries').trend.slice(-3), [null, 100, 0])
  assert.equal(rank('Retries').reliability[5].passed, 1)
  for (const [metric, expected] of [
    ['Tokens', 300],
    ['Calls', 4],
    ['Time', 4500],
  ]) {
    const { current } = modelUsage(groups, [], now, 7, metric)
    assert.equal(current.range(0, 6).value, expected)
    assert.deepEqual(current.range(5, 5).sessions, [fixed])
  }
  const review = modelRows(rows, 'review')
  assert.equal(review[0].model, 'Luna')
  assert.equal(modelUsage(review, [], now, 7, 'Tokens').current.range(0, 6).value, 400)
})

test('unknown outcomes stay separate from failures, and missing measurements never become zero', () => {
  const failed = sample('failed', 0, { stage: 'failed', usage: [call(0, null)] })
  const stopped = sample('stopped', 0, { stage: 'cancelled' })
  const unknown = sample('unknown', -1, { turns: [visit('coding')], usage: [call(0, null)] })
  const automated = sample('automatic', 0, { turns: [{ ...visit('coding'), automated: true }] })
  const groups = modelRows([failed, stopped, unknown, automated], 'coding')
  const [item] = modelRanking(groups, now, 7, 'First pass')
  assert.equal(item.value, null)
  assert.equal(item.reliability[5].total, 0)
  assert.deepEqual(item.reliability[6].rows, [failed])
  assert.equal(item.reliability[6].passed, 0)
  const { current } = modelUsage(groups, [], now, 7, 'Tokens')
  assert.equal(current.values[5], null)
  assert.equal(current.range(0, 6).partial, true)
  assert.deepEqual(current.range(0, 6).sessions, [stopped])
})

test('each stage in the example has 90 local days and a separate comparison period', () => {
  const data = exampleMetrics(now, [])
  for (const role of roles) {
    const current = modelRows(period(data, now, 90, 'all'), role)
    const prior = modelRows(period(data, now, 90, 'all', true), role)
    const ranked = modelRanking(current, now, 90, 'Tokens')
    assert.ok(ranked.length >= 2)
    for (const item of ranked) {
      assert.equal(item.reliability.length, 90)
      assert.equal(item.trend.length, 13)
      assert.equal(item.value, item.group.avgTokens)
    }
    for (const metric of totals) {
      const plot = modelUsage(current, prior, now, 90, metric)
      assert.equal(plot.current.values.length, 90)
      assert.ok(plot.current.range(0, 89).value > 0)
      assert.ok(plot.prior.range(0, 89).value > 0)
      assert.ok(plot.current.dates[0] > plot.prior.dates[89])
    }
  }
})
