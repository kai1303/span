import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { evidence } from '../src/shell/agentEvidence.ts'
import { customRange, dayCount, insightView, insightsPath } from '../src/domains/insights/view.ts'
import { dailyActivity } from '../src/domains/insights/activitySeries.ts'
import { workFlow } from '../src/domains/insights/workFlow.ts'
import { pulseTrends } from '../src/domains/insights/team.ts'
import { buildReport } from '../src/domains/insights/report.ts'

const today = '2026-12-26'
const from = '2026-12-09'
const to = '2026-12-10'
const range = { from, to }
const query = 'from=' + from + '&to=' + to
const item = (kind, id, fields) => ({ ...draftItem(kind), title: id, id, ...fields })
const shipped = (day) =>
  item('issue', day, { status: 'Completed', completedAt: new Date(day + 'T23:59').getTime() })
const context = (path, items) => evidence({ ...readRoute('#/' + path), items, today }, 'Summary')

test('custom dates include both boundaries across leap days, DST and single days', () => {
  assert.equal(dayCount('2024-02-28', '2024-03-01'), 3)
  assert.equal(dayCount('2026-03-07', '2026-03-09'), 3)
  assert.equal(dayCount(to, to), 1)
  for (const page of ['insights', 'metrics', 'health', 'reports']) {
    const path = insightsPath(page, range)
    assert.deepEqual(customRange(readRoute('#/' + path).page.insightQuery), {
      ...range,
      days: 2,
      custom: true,
    })
  }
  for (const invalid of [
    'from=' + from,
    'from=2026-02-29&to=' + to,
    'from=' + to + '&to=' + from,
    'from=' + from + '&to=2026-12-27',
  ]) {
    const view = insightView('reports', 'template=monthly&' + invalid, today)
    assert.equal(view.custom, false)
    assert.equal(view.days, 30)
    assert.equal(view.to, today)
  }
})
test('delivery totals, ribbons and report drafts agree on historical completions and keep open deadlines current', () => {
  const items = ['2026-12-08', from, to, '2026-12-11'].map(shipped)
  items.push(item('issue', 'due', { target: '2026-12-20' }))
  const view = insightView('reports', query, today)
  const flow = workFlow(items, today, view.days, view.to)
  assert.equal(flow.completed, 2)
  assert.equal(flow.paths.find((r) => r.id === 'due').steps.at(-1).id, 'late')
  const activity = context('insights?' + query, items).summary.activity[0]
  assert.equal(activity.value, 2)
  assert.equal(activity.previous, 1)
  const report = buildReport(items, today, view.template, view)
  assert.deepEqual(
    report.facts.done.map((r) => r.id),
    [from, to],
  )
  assert.match(report.title, /2026-12-09 – 2026-12-10/)
  assert.equal(context('reports?' + query, items).summary.report, report.body)
})
test('historical metric values and pulse comparisons exclude later readings in the chart and agent', () => {
  const history = [
    { date: '2026-12-07', value: 1 },
    { date: to, value: 3 },
    { date: today, value: 5 },
  ]
  const items = [
    item('metric', 'value', { value: 5, goal: 4, history }),
    ...history.map(({ date, value }) => item('pulse', date, { start: date, value, category: 'Morale' })),
  ]
  const metrics = context(insightsPath('metrics', range, 'value'), items)
  assert.equal(metrics.summary.indicator.value, 3)
  assert.equal(metrics.summary.indicator.distance, '1 below goal')
  assert.equal(metrics.records[0].value, 3)
  const health = context('health?' + query, items)
  assert.equal(health.summary.teamPulse[0].mean, 3)
  assert.equal(health.records.length, 1)
  assert.equal(pulseTrends(items, to, 2)[0].delta, 2)
  assert.equal(context('metrics?from=' + from + '&to=' + from, items).summary.indicator.value, undefined)
})
test('large periods bound chart size without dropping completions or counting outside the range', () => {
  const items = ['2023-12-31', '2024-01-01', to, today].map(shipped)
  const bars = dailyActivity(items, to, dayCount('2024-01-01', to))
  assert.ok(bars.length <= 56)
  assert.equal(
    bars.reduce((sum, r) => sum + (r.values.issue ?? 0), 0),
    2,
  )
  assert.equal(dailyActivity(items, to, 1)[0].values.issue, 1)
})
