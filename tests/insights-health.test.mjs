import test from 'node:test'
import assert from 'node:assert/strict'
import { insightView } from '../src/domains/insights/view.ts'
import { coverage } from '../src/domains/insights/team.ts'
import { healthData, defaults } from '../src/domains/insights/health/model.ts'
import { sampleHealth } from '../src/domains/workspace/sampleHealth.ts'
import { prepareConversation } from '../src/domains/people/domain.ts'
import { activityDetails } from '../src/domains/insights/health/activityDetails.ts'

const today = '2026-12-26'
const range = insightView('health', 'days=7', today)
const now = new Date(today + 'T09:40')
const item = (kind, id, extra = {}) => ({
  kind,
  id,
  title: id,
  start: today,
  status: 'Planned',
  projectId: '',
  ...extra,
})
const maya = item('person', 'Maya', { cadence: 'Weekly' })
const meeting = item('meeting', 'Review', { category: '1:1', people: ['Maya'], status: 'Completed' })
const pulse = item('pulse', 'On-call', { category: 'Workload', value: 4, projectId: 'p' })
test('heatmap counts events once and excludes non-team, planned and canceled meetings', () => {
  const data = healthData(
    [
      maya,
      meeting,
      pulse,
      { ...meeting, status: 'Planned' },
      { ...meeting, status: 'Canceled' },
      { ...meeting, people: ['outside'] },
      { ...meeting, category: 'Sync' },
      { ...pulse, status: 'Canceled' },
      { ...pulse, value: null },
      { ...pulse, start: '2026-12-19' },
    ],
    range,
    defaults,
  )
  assert.deepEqual(data.events, [pulse, meeting])
  assert.equal(data.total, 1)
  assert.equal(data.signals[0].mean, undefined)
  assert.equal(data.signals[1].mean, 4)
  assert.equal(data.distribution[3].values.Workload, 1)
})
test('combined search and filters have consistent counts, names, and prior period comparisons', () => {
  const items = [
    maya,
    meeting,
    pulse,
    item('project', 'p', { title: 'Migration' }),
    { ...pulse, value: 2 },
    { ...pulse, start: '2026-12-19', value: 3 },
    { ...pulse, projectId: 'x' },
  ]
  for (const search of ['workload', ' SUSTAINABLE PACE ', 'migration', 'on-call']) {
    const data = healthData(items, range, { search, project: 'p', rating: '4', dimension: 'Workload' })
    assert.deepEqual(data.history, [pulse])
    assert.deepEqual(data.events, [pulse])
    assert.equal(data.total, 3)
    assert.equal(data.signals.length, 1)
    assert.equal(data.signals[0].name, 'Sustainable pace')
    assert.equal(data.signals[0].delta, undefined)
  }
  const data = healthData(items, range, { ...defaults, project: 'p' })
  assert.equal(data.signals[1].delta, 0)
  assert.equal(data.signals[1].data[0].value, 3)
  assert.equal(data.meetings.length, 0)
})
test('members without previous 1:1s are not overdue, ordinary tasks and stakeholder actions are separate', () => {
  const regular = item('issue', 'Normal', { owner: 'Maya' })
  const follow = item('issue', 'Follow', { owner: 'Maya', sourceId: 'Review' })
  const free = item('issue', 'Free')
  const items = [
    maya,
    item('person', 'Leo', { cadence: 'Weekly' }),
    { ...meeting, start: '2026-12-01' },
    regular,
    follow,
    free,
    { ...meeting, id: 'Other', people: ['external'] },
    { ...follow, id: 'External', owner: 'external', sourceId: 'Other' },
  ]
  const c = coverage(items, today, now)
  assert.equal(c.overdue, 1)
  assert.equal(c.members.find((m) => m.person.id === 'Leo').due, undefined)
  assert.deepEqual(c.followUps, [follow])
  assert.deepEqual(c.unassignedRows, [free])
  const prep = prepareConversation(items, 'Maya', now)
  assert.deepEqual(prep.followUps, [follow])
  assert.equal(prep.actions.length, 2)
})
test('example history is isolated and fills a twelve-week calendar', () => {
  const items = [maya, pulse]
  const samples = sampleHealth(items, today)
  const span = insightView('health', '', today)
  assert.equal(span.days, 84)
  const preview = healthData([...items, ...samples], span, defaults)
  assert.equal(preview.meetings.length, 12)
  assert.ok(preview.history.length > 40)
  assert.equal(new Set(samples.map((i) => i.id)).size, samples.length)
  assert.deepEqual(healthData(items, span, defaults).events, [pulse])
})
test('dense ranges show weekly means per check-in, including duplicate day readings', () => {
  const span = insightView('health', 'days=84', today)
  const rows = Array.from({ length: 16 }, (_, i) => ({
    ...pulse,
    id: String(i),
    start: '2026-10-' + String(4 + i).padStart(2, '0'),
    value: 3,
  }))
  const data = healthData([...rows, { ...pulse, start: span.from, value: 1 }], span, defaults)
  assert.equal(data.weekly, true)
  assert.equal(data.signals[1].data.length, 3)
  assert.deepEqual(data.signals[1].data[0], { date: span.from, value: 2.75 })
  assert.equal(data.events.length, 17)
})

test('activity layers keep only the selected date and expose no note text in the visible content', () => {
  const records = [
    { ...pulse, body: 'private note' },
    { ...meeting, time: '11:00', body: 'private conversation' },
    { ...pulse, start: '2026-12-25' },
  ]
  const details = activityDetails(records, today)
  assert.equal(details.length, 2)
  assert.equal(details[0].item, records[0])
  assert.deepEqual(
    details.map(({ item, ...visible }) => visible),
    [
      { label: 'Sustainable pace', value: '4 / 5', caption: 'On-call' },
      { label: 'Review', value: '11:00', caption: 'Completed 1:1' },
    ],
  )
  assert.deepEqual(activityDetails(records, '2026-12-10'), [])
})
