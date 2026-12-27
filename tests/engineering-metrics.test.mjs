import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { trend, groupLabels, metricGroup, targetLabels } from '../src/domains/insights/indicators.ts'
import { presets } from '../src/domains/insights/presets.ts'
import { insightView } from '../src/domains/insights/view.ts'
import {
  reading,
  filterMetrics,
  metricIndex,
  defaultFilters,
  attainment,
  projectScores,
  goalLabel,
} from '../src/domains/insights/metrics/model.ts'
import { byUnit, highlights, chartGroups } from '../src/domains/insights/metrics/summary.ts'
import { sampleMetrics } from '../src/domains/workspace/sampleMetrics.ts'

const today = '2026-12-26'
const week = insightView('metrics', 'days=7', today)
const point = (date, value) => ({ date, value })
const metric = (title, value, fields = {}) => ({
  ...draftItem('metric'),
  id: title,
  title,
  goal: 4,
  value,
  history: [point(today, value)],
  ...fields,
})
const projects = ['platform', 'migrate', 'mobile'].map((id) => ({
  ...draftItem('project'),
  id,
  title: id + ' project',
}))
const fixtures = sampleMetrics(projects, today)

test('same windows give identical values, missing readings stay missing, and prior data is distinct', () => {
  const stale = metric('Availability', 98, { history: [point('2026-12-19', 98)] })
  for (const custom of [false, true]) {
    const r = trend(stale, today, 7, custom)
    assert.equal(r.value, undefined)
    assert.equal(r.distance, undefined)
    assert.equal(r.change, undefined)
    assert.equal(r.previous.value, 98)
    assert.deepEqual(r.data, [])
  }
  const current = { ...stale, value: 99, unit: '%', history: [point(today, 99), point('2026-12-19', 98)] }
  assert.deepEqual(trend(current, today, 7, true), trend(current, today, 7, false))
  assert.equal(trend(current, '2026-12-19', 7, true).value, 98)
  assert.equal(trend(current, today, 7).change, '+1 pp')
  assert.equal(trend(current, today, 7).data.length, 1)
  assert.equal(trend(current, today, 7).spark.length, 2)
  assert.equal(trend({ ...current, history: [] }, today, 7).value, undefined)
})
test('direction, zeroes and missing goals are evaluated independently', () => {
  const lower = metric('Cycle time', 3, { unit: 'days', history: [point('2026-12-19', 5), point(today, 3)] })
  const high = { ...lower, labels: targetLabels(lower, false) }
  const row = reading(lower, week, 'A')
  assert.equal(row.status, 'On target')
  assert.equal(row.improvement, true)
  assert.equal(goalLabel(row), '≤ 4 days')
  assert.equal(reading(high, week, 'A').status, 'Off target')
  assert.equal(reading(high, week, 'A').improvement, false)
  const rows = [
    lower,
    high,
    metric('Incident count', 0, { goal: 0 }),
    metric('Custom', 2, { goal: undefined }),
    metric('Stale', 1, { history: [] }),
  ].map((r) => reading(r, week, 'A'))
  assert.deepEqual(
    attainment(rows).counts.map((g) => g.value),
    [2, 1, 1, 1],
  )
  assert.equal(attainment(rows).percent, 67)
  assert.equal(attainment(rows.slice(3)).percent, undefined)
  assert.equal(projectScores(rows)[0].tracked, 3)
})
test('filters compose across charts, library, KPI cards and project scores', () => {
  const items = [
    ...projects,
    ...fixtures,
    metric('Canceled', 1, { status: 'Canceled' }),
    metric('Hidden', 1, { sourceId: 'private' }),
  ]
  const { rows } = metricIndex(items, week)
  assert.equal(rows.length, 6)
  assert.deepEqual(
    highlights(rows).map((r) => r.item.title),
    ['Cycle time', 'Deployment frequency', 'Change failure rate', 'Recovery time'],
  )
  const subset = filterMetrics(rows, {
    search: '  RATE  mobile ',
    group: 'Quality',
    project: 'mobile',
    status: 'Off target',
  })
  assert.deepEqual(
    subset.map((r) => r.item.title),
    ['Defect rate'],
  )
  assert.deepEqual(chartGroups(subset)[0].rows, subset)
  assert.equal(projectScores(subset)[0].percent, 0)
  assert.equal(filterMetrics(rows, { ...defaultFilters, search: 'unknown' }).length, 0)
  assert.equal(filterMetrics(rows, defaultFilters).length, rows.length)
  assert.deepEqual(
    byUnit(chartGroups(rows)[0].rows).map(([unit, rs]) => [unit, rs.length]),
    [
      ['days', 2],
      ['/week', 1],
    ],
  )
})
test('all fourteen templates retain explicit group and direction, and overrides preserve other labels', () => {
  assert.equal(presets.length, 14)
  for (const p of presets) {
    const m = { ...metric(p.value, 2), ...p.fields }
    assert.equal(metricGroup(m), p.group)
    assert.equal(reading(m, week, 'A').lower, p.lower)
    assert.equal(metricGroup({ ...m, labels: groupLabels(m, '') }), undefined)
  }
  const item = metric('Lead time', 3, { labels: ['Pinned', 'Metric: Delivery'] })
  assert.deepEqual(targetLabels(item, false), ['Pinned', 'Metric: Delivery', 'Target: Higher'])
  assert.equal(sampleMetrics([...projects, ...fixtures], today).length, 0)
})
