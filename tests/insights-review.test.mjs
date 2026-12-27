import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { readRoute, routeFor } from '../src/shell/navigation.ts'
import { evidence } from '../src/shell/agentEvidence.ts'
import { buildReport } from '../src/domains/insights/report.ts'
import { templates } from '../src/domains/insights/view.ts'
import { dailyActivity } from '../src/domains/insights/activitySeries.ts'
import { coverage, pulseTrends } from '../src/domains/insights/team.ts'
import { trend, groupLabels, metricGroup } from '../src/domains/insights/indicators.ts'

const today = '2026-12-26'
const at = (day) => new Date(day + 'T11:00').getTime()
const item = (kind, id, fields = {}) => ({ ...draftItem(kind), title: id, id, ...fields })
const facts = (path, items) => evidence({ ...readRoute('#/' + path), items, today }, 'Summary').summary
test('all report templates keep personal follow-ups and descendants out of previews, drafts and Agent summaries', () => {
  const items = [
    item('meeting', 'confidential', { category: '1:1' }),
    item('growth', 'secret'),
    item('issue', 'hidden due', { sourceId: 'confidential', target: today }),
    item('issue', 'hidden child', { sourceId: 'hidden due', status: 'Completed', completedAt: at(today) }),
    item('issue', 'hidden done', { sourceId: 'secret', status: 'Completed', completedAt: at(today) }),
    item('commitment', 'hidden orphan', { sourceId: 'missing', target: today }),
    item('person', 'Maya'),
    item('decision', 'Release', { owner: 'Maya', target: today }),
    item('issue', 'Shipped', { status: 'Completed', completedAt: at(today) }),
  ]
  for (const t of templates) {
    const report = buildReport(items, today, t)
    assert.doesNotMatch(JSON.stringify(report), /hidden|confidential|secret/)
    assert.match(report.body, /Release · due 2026-12-26 · Maya/)
    assert.match(report.body, /Shipped/)
    assert.equal(facts('reports?template=' + t.key, items).report, report.body)
  }
})
test('metric history, daily totals and Agent follow selection across date windows', () => {
  const earlier = '2026-12-05'
  const metric = item('metric', 'Payment', {
    value: 97.9,
    unit: '%',
    goal: 99,
    history: [
      { date: earlier, value: 97 },
      { date: today, value: 97.9 },
    ],
  })
  const items = [
    item('metric', 'Latency', { value: 22 }),
    metric,
    item('issue', 'done', { status: 'Completed', completedAt: at(earlier) }),
  ]
  for (const days of [7, 30]) {
    const result = facts('metrics?days=' + days + '&indicator=Payment', items)
    const n = days === 7 ? 0 : 1
    assert.equal(result.activity[0].value, n)
    assert.equal(result.indicator.title, 'Payment')
    assert.equal(result.indicator.distance, '1.1 pp below goal')
    assert.equal(result.indicator.data.length, n + 1)
    assert.equal(
      trend(
        {
          ...metric,
          history: [
            { date: '2026-12-19', value: 97 },
            { date: today, value: 97.9 },
          ],
        },
        today,
        7,
      ).change,
      '+0.9 pp',
    )
    assert.equal(
      dailyActivity(items, today, days).reduce((sum, r) => sum + (r.values.issue ?? 0), 0),
      n,
    )
  }
  assert.equal(trend({ ...metric, value: 99 }, today, 30).distance, 'At goal')
  assert.equal(routeFor(metric, readRoute('#/insights').page), 'metrics/Payment')
  assert.equal(facts('insights?days=30', items).activity[0].value, 1)
  assert.equal(metricGroup({ ...metric, labels: groupLabels(metric, 'Quality') }), 'Quality')
})
test('team pulse keeps missing dimensions distinct from zero and compares adjacent periods', () => {
  const signal = (start, value) => item('pulse', start, { start, value, category: 'Workload' })
  const [morale, workload] = pulseTrends([signal('2026-11-26', 2), signal(today, 3), signal(today, 5)], today)
  assert.equal(morale.mean, undefined)
  assert.deepEqual(workload.data, [{ date: today, value: 4 }])
  assert.equal(workload.delta, 2)
})
test('1:1 cadence, upcoming coverage, workloads and private follow-ups stay separate', () => {
  const session = { category: '1:1', people: ['Maya'], minutes: 30, time: '14:00' }
  const data = coverage(
    [
      item('person', 'Maya', { cadence: 'Weekly' }),
      item('person', 'Lee'),
      item('meeting', 'prev', { ...session, status: 'Completed', start: '2026-12-15' }),
      item('meeting', 'next', { ...session, start: today }),
      item('issue', 'private', { owner: 'Maya', sourceId: 'prev', target: '2026-12-24' }),
    ],
    today,
    new Date(at(today)),
  )
  assert.deepEqual([data.scheduled, data.overdue, data.followUps.length], [1, 1, 1])
  assert.equal(data.members.find((m) => m.person.id === 'Maya').late, 1)
})
