import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { overviewData } from '../src/domains/insights/overviewData.ts'
import { insightView, navigationRange, insightsPath } from '../src/domains/insights/view.ts'
import { telemetry } from '../src/domains/insights/activity.ts'
import { workFlow } from '../src/domains/insights/workFlow.ts'

const today = '2026-12-26'
const week = insightView('insights', '', today)
const item = (kind, id, fields = {}) => ({ ...draftItem(kind), id, title: id, ...fields })
const done = (id, day, fields = {}) =>
  item('commitment', id, { status: 'Completed', completedAt: new Date(day + 'T23:59').getTime(), ...fields })
const ids = (rows) => rows.map((r) => r.id)

test('presets and custom periods survive Insights navigation and report template changes', () => {
  for (const query of ['days=7', 'days=30', 'days=90', 'from=2026-11-27&to=2026-12-10']) {
    const range = navigationRange('insights', query)
    for (const page of ['metrics', 'health', 'reports']) {
      const path = insightsPath(page, range, page === 'reports' ? 'monthly' : '')
      const next = path.split('?')[1]
      assert.deepEqual(navigationRange(page, next), range)
      assert.equal(insightView(page, next, today).days, insightView('insights', query, today).days)
    }
  }
  assert.equal(navigationRange('reports', 'template=monthly'), 30)
  assert.equal(navigationRange('insights', 'days=900'), 7)
})
test('late commitments count towards throughput only and unknown deadlines never inflate rates', () => {
  const items = [
    done('on', today, { target: today }),
    done('late', today, { target: '2026-12-25' }),
    done('unknown', today, { target: '' }),
    done('legacy', today, {
      completedAt: undefined,
      updated: new Date(today + 'T12:00').getTime(),
      target: today,
    }),
    done('prior', '2026-12-19', { target: '2026-12-19' }),
  ]
  const data = overviewData(items, week, today)
  assert.equal(data.done.length, 4)
  assert.equal(data.deadlines.rate, 50)
  assert.deepEqual(ids(data.deadlines.unknown), ['unknown', 'legacy'])
  assert.deepEqual(ids(data.deadlines.onTime), ['on'])
  assert.deepEqual(ids(data.changes[0].rows), ['late'])
  assert.equal(telemetry(items, today)[2].label, 'Commitments completed')
  assert.equal(data.bars.at(-1).values.commitment, 4)
})
test('owner and project intersection limits the flow, aging, trends and new changes without exposing private work', () => {
  const fields = { owner: 'lead', projectId: 'p' }
  const items = [
    item('project', 'p'),
    item('project', 'other'),
    item('person', 'lead'),
    ...[1, 7, 8, 14, 15].map((n) => item('issue', String(n), { ...fields, target: '2026-12-' + (26 - n) })),
    item('issue', 'due', { ...fields, target: today }),
    item('issue', 'unassigned', { projectId: 'p' }),
    item('issue', 'outside', { ...fields, projectId: 'other' }),
    item('growth', 'private'),
    done('hidden', today, { ...fields, sourceId: 'private' }),
    done('shipped', today, fields),
  ]
  const data = overviewData(items, week, today, 'p', 'lead')
  assert.deepEqual(
    data.ages.map((g) => g.rows.length),
    [2, 2, 1],
  )
  assert.deepEqual(ids(data.changes[0].rows), ['7', '1'])
  assert.deepEqual(ids(data.done), ['shipped'])
  assert.deepEqual(ids(data.buckets.at(-1).rows), ['shipped'])
  assert.equal(workFlow(items, today, 7, today, data.scope).rows.length, 7)
  assert.deepEqual([...overviewData(items, week, today, 'p', 'unassigned').scope], ['unassigned'])
})
test('historical overview excludes current projects and open work and measures dated decisions only', () => {
  const range = insightView('insights', 'from=2026-11-27&to=2026-12-10', today)
  const items = [
    item('project', 'p'),
    item('issue', 'open', { projectId: 'p', target: '2026-12-04' }),
    done('late', '2026-12-10', { kind: 'decision', start: '2026-12-08', target: '2026-12-09' }),
    done('no start', '2026-12-01', { kind: 'decision', start: '' }),
    done('new', today),
  ]
  const data = overviewData(items, range, today)
  assert.equal(data.turnaround, 2)
  assert.equal(data.projects.length, 0)
  assert.equal(data.overdue.length, 0)
  assert.deepEqual(ids(workFlow(items, today, range.days, range.to, data.scope).rows), ['late', 'no start'])
  assert.deepEqual(ids(data.changes[0].rows), ['late'])
})
test('only recorded pulse categories are shown and only declines become changes', () => {
  const rows = [
    item('pulse', 'before', { category: 'Workload', value: 4, start: '2026-12-19' }),
    item('pulse', 'now', { category: 'Workload', value: 3, start: today }),
  ]
  const data = overviewData(rows, week, today)
  assert.deepEqual(
    data.pulses.map((p) => p.label),
    ['Workload'],
  )
  assert.equal(data.pulses[0].mean, 3)
  assert.deepEqual(ids(data.changes[0].rows), ['now'])
  assert.equal(overviewData(rows.slice(1), week, today).changes.length, 0)
})
