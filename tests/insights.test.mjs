import test from 'node:test'
import assert from 'node:assert/strict'
import { teamHealth, telemetry, weeklyReport, validate } from '../src/domains/insights/domain.ts'

const today = '2027-01-05'
const at = (date) => new Date(date + 'T23:59:59').getTime()
const task = { kind: 'issue', title: 'Ship checkout', status: 'Completed', updated: at(today) }
test('adjacent reporting periods use local calendar days, retaining completion dates after edits', () => {
  const [tasks, decisions] = telemetry(
    [
      task,
      { ...task, completedAt: at('2026-12-30') },
      { ...task, completedAt: at('2026-12-29') },
      { ...task, completedAt: at('2026-12-22') },
      { ...task, status: 'Planned' },
      { ...task, kind: 'decision' },
    ],
    today,
  )
  assert.deepEqual([tasks.value, tasks.previous], [2, 1])
  assert.deepEqual([decisions.value, decisions.previous], [1, 0])
})
test('team health uses only recorded signals within the last 30 days', () => {
  const pulse = { kind: 'pulse', start: today, value: 5, category: 'Workload' }
  const [morale, workload] = teamHealth(
    [
      pulse,
      { ...pulse, value: 3, start: '2026-12-07' },
      { ...pulse, start: '2026-12-06' },
      { ...pulse, start: '2027-01-06' },
      { ...pulse, status: 'Canceled' },
    ],
    today,
  )
  assert.equal(morale.mean, undefined)
  assert.deepEqual([workload.mean, workload.count], [4, 2])
  assert.throws(() => validate({ ...pulse, value: 6 }, []))
  assert.throws(() => validate({ kind: 'metric', value: NaN }, []))
})
test('weekly summaries connect risks to projects and exclude confidential notes and out-of-window work', () => {
  const body = weeklyReport(
    [
      task,
      { kind: 'project', id: 'p', title: 'Checkout API' },
      { kind: 'risk', projectId: 'p', title: 'Vendor delay', target: '2027-01-04', body: 'Private context' },
      { kind: 'decision', title: 'Choose gateway' },
      { kind: 'growth', title: 'Private review' },
      { kind: 'commitment', title: 'Send plan', target: '2027-01-12' },
      { kind: 'issue', title: 'Future work', target: '2027-01-13' },
      { kind: 'objective', title: 'Latency', baseline: 400, value: 300, goal: 200 },
    ],
    today,
  )
  for (const fragment of [
    'Ship checkout',
    'Vendor delay · Checkout API · overdue since',
    'Choose gateway',
    'Send plan',
    'Latency · 50%',
  ])
    assert.ok(body.includes(fragment), fragment)
  assert.doesNotMatch(body, /Private|Future work/)
})

test('weekly reports use the delivery policy when upstream dependencies are complete', () => {
  const report = weeklyReport(
    [
      { kind: 'project', id: 'upstream', status: 'Completed', title: 'Provider API' },
      { kind: 'project', id: 'launch', status: 'In Progress', title: 'Launch' },
      {
        kind: 'risk',
        projectId: 'launch',
        category: 'Dependency',
        sourceId: 'upstream',
        title: 'Await API',
        health: 'Critical',
      },
    ],
    today,
  )
  assert.match(report, /Launch · On track/)
  assert.match(report, /0 open risks or dependencies/)
  assert.doesNotMatch(report, /Await API/)
})
