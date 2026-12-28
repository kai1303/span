import test from 'node:test'
import assert from 'node:assert/strict'
import { activityTrend, collaborationPlot } from '../src/domains/people/intelligence/chartData.ts'
import { draftItem } from '../src/workspace.ts'
import { dateKey, moveDay, parseDay } from '../src/design-system/dates.ts'
import { history, range, teamActivity } from '../src/domains/people/intelligence/contributions.ts'
import { memberInsights, pullSource } from '../src/domains/people/intelligence/evidence.ts'
import { contributionFlow } from '../src/domains/people/intelligence/flow.ts'
import {
  agendaSuggestions,
  appendTopics,
  changes,
  growthBody,
  parsePreparation,
  preparationRequest,
} from '../src/domains/people/intelligence/preparation.ts'
import { sections, reviewFields } from '../src/domains/people/growth/notes.ts'
import { meetingBody, readAgenda } from '../src/domains/people/meetingNotes.ts'
const now = new Date('2026-03-22T09:00')
const today = dateKey(now)
const time = (n) => +parseDay(moveDay(today, -n))
const row = (kind, id, extra = {}) => ({
  ...draftItem(kind),
  id,
  title: id,
  body: 'Private notes',
  status: 'In Progress',
  ...extra,
})
const maya = row('person', 'maya', { githubId: 'M' })
const leo = row('person', 'leo', { githubId: 'L' })
const done = (id, n, extra = {}) =>
  row('issue', id, { owner: 'maya', status: 'Completed', completedAt: time(n), ...extra })
const m = { id: 'M', login: 'changed-name' },
  l = { id: 'L', login: 'leo' }
const pr = {
  title: 'A PR',
  number: 5,
  merged: time(2) / 1000,
  author: m,
  reviews: [
    { user: l, at: time(3) / 1000 },
    { user: l, at: time(4) / 1000 },
    { user: m, at: time(2) / 1000 },
  ],
}
const { pulls, accounts } = history([
  {
    repo: 'demo/tools',
    history: [pr, { ...pr, number: 4, author: { id: 'U', login: 'guest' }, reviews: [] }],
  },
])

test('member activity uses equal local windows, assignment and explicit completion dates', () => {
  const data = memberInsights(
    [
      maya,
      leo,
      done('first', 29),
      done('second', 30),
      done('older', 60),
      done('future', -1),
      done('other', 1, { owner: 'leo', people: ['maya'] }),
      done('missing', 0, { completedAt: undefined, updated: +now }),
      row('incident', 'outage'),
      done('follow', 0, { sourceId: 'outage' }),
      row('commitment', 'late', { people: ['maya'], target: moveDay(today, -1) }),
      row('service', 'API', { owner: 'maya' }),
      row('delegation', 'coach', { owner: 'maya' }),
      row('growth', 'goal', { people: ['maya'], category: 'Growth goal', value: 50 }),
      row('growth', 'confidential', { people: ['leo'], start: today }),
      row('growth', 'past-review', { people: ['maya'], start: today, category: 'Performance review' }),
    ],
    maya,
    pulls,
    now,
    30,
  )
  assert.deepEqual(
    data.metrics[0].rows.map((s) => s.title),
    ['follow', 'first'],
  )
  assert.deepEqual(
    data.metrics[0].previous.rows.map((s) => s.title),
    ['second'],
  )
  assert.equal(data.metrics.find((g) => g.label === 'Incident follow-ups completed').rows.length, 1)
  for (const key of ['Overdue commitments', 'Responsibilities', 'Services owned', 'Growth goals'])
    assert.equal(data.groups.find((g) => g.label === key).rows.length, 1)
  assert.equal(data.sources.find((s) => s.title === 'goal').fact, 'Active goal · 50%')
  assert.ok(!data.sources.some((s) => ['past-review', 'confidential', 'other'].includes(s.title)))
  const suggestions = agendaSuggestions(data, false)
  assert.ok(suggestions.some((s) => s.title === 'late'))
  assert.ok(suggestions.some((s) => s.title === 'goal'))
  assert.ok(!suggestions.some((s) => s.pr || s.title === 'confidential'))
  assert.ok(changes(data, false).every((s) => !s.fact.includes('sampled')))
})
test('reviews use stable account IDs, unique pairs, submission date and observable denominators', () => {
  const items = [
    maya,
    leo,
    row('service', 'API', { service: { repository: 'https://github.com/Demo/Tools.git' } }),
  ]
  const result = teamActivity(items, pulls, range(today, 7))
  assert.equal(accounts.get('M').login, 'changed-name')
  assert.equal(result.edges.length, 1)
  assert.deepEqual(
    result.edges.map((e) => [e.from, e.to, e.rows.length]),
    [['leo', 'maya', 1]],
  )
  assert.equal(result.repos[0].rows.length, 2)
  assert.equal(result.repos[0].services[0].id, 'API')
  assert.equal(result.repos[0].authors, 2)
  assert.equal(result.repos[0].unmapped.length, 1)
  assert.equal(teamActivity(items, pulls, range(today, 3)).edges.length, 0)
  assert.equal(teamActivity([leo], pulls, range(today, 7)).edges.length, 0)
  assert.equal(
    memberInsights(items, leo, pulls, now, 7).metrics.find((g) => g.label === 'Authors supported').count,
    1,
  )
})
test('contribution ribbons keep identical task IDs through all four stages and exclude private descendants', () => {
  const { layout, rows } = contributionFlow(
    [
      maya,
      row('project', 'project'),
      row('growth', 'private'),
      done('hidden', 2, { sourceId: 'private' }),
      done('orphan', 1, { sourceId: 'unknown' }),
      done('ambiguous', 3, { owner: '', people: ['maya', 'leo'] }),
      done('shipped', 1, { projectId: 'project', labels: ['bug'], target: today }),
    ],
    range(today, 7),
  )
  assert.deepEqual(
    rows.map((r) => r.id),
    ['shipped'],
  )
  assert.deepEqual(
    layout.stages.map((s) => s[0].label),
    ['maya', 'project', 'Bug fixes', 'On time'],
  )
  assert.deepEqual(
    layout.bands.map((b) => b[0].ids),
    [['shipped'], ['shipped'], ['shipped']],
  )
})
test('preparation projects selected facts only, rejects bad citation indexes and leaves judgment fields empty', () => {
  const data = memberInsights([maya, done('chosen', 2), done('unselected', 3)], maya, pulls, now, 7)
  const selected = [data.sources[0], pullSource(pulls[0])]
  const request = preparationRequest('Performance review', selected)
  assert.doesNotMatch(JSON.stringify(request), /Private notes|changed-name|unselected|demo\/tools/)
  assert.throws(() => parsePreparation('[{"index":1,"text":"a"},{"index":1,"text":"b"}]', 2))
  assert.throws(() => parsePreparation('invalid', 1))
  const lines = parsePreparation('[{"index":2,"text":"b"},{"index":1,"text":"a"}]', 2)
  assert.deepEqual(lines, ['a', 'b'])
  const { fields, notes } = sections(growthBody('Performance review', selected, lines, false), reviewFields)
  assert.equal(notes, 'a\nb')
  assert.equal(fields['Promotion readiness'], '')
  assert.equal(fields['Strengths'], '')
  assert.match(fields['Supporting evidence'], /#\/tasks\/chosen/)
  assert.match(fields['Supporting evidence'], /github.com\/demo\/tools\/pull\/5/)
  assert.doesNotMatch(fields['Supporting evidence'], /unselected/)
})
test('agenda preparation preserves notes and checked topics and tolerates retries', () => {
  const before = meetingBody([{ title: 'Existing', done: true }], 'Original notes')
  const after = appendTopics(before, ['New topic', 'Existing'])
  assert.equal(appendTopics(after, ['New topic']), after)
  assert.deepEqual(readAgenda(after), {
    topics: [
      { title: 'Existing', done: true },
      { title: 'New topic', done: false },
    ],
    notes: 'Original notes',
  })
})

test('trend keeps elapsed local days, reference units, overlapping days off and precise drilldowns', () => {
  const period = range(today, 90)
  const first = { day: period.from },
    last = { day: today }
  const chart = activityTrend(
    period,
    [first, last],
    [first, last],
    [
      { start: moveDay(today, -1), end: today },
      { start: today, end: today },
    ],
  )
  assert.equal(chart.data.length, 18)
  assert.equal(chart.width, 5)
  assert.equal(chart.baseline, 2 / 18)
  assert.deepEqual(chart.daysOff, [moveDay(today, -1), today])
  assert.deepEqual(chart.data[0].rows, [first])
  assert.deepEqual(chart.data.at(-1).rows, [last])
  assert.equal(chart.data[1].values.count, 0)
  assert.equal(activityTrend(range(today, 7), [], [last]).baseline, 1 / 7)
})
test('authorship and review points combine coincident counts without dropping evidence', () => {
  const guest = row('person', 'guest', { githubId: 'U' })
  const points = collaborationPlot(teamActivity([maya, leo, guest], pulls, range(today, 7)))
  assert.equal(points.length, 2)
  const both = points.find((p) => p.x === 1)
  assert.equal(both.members.length, 2)
  assert.equal(both.text, '2')
  assert.deepEqual(both.members.map((m) => m.rows[0].pr.number).sort(), [4, 5])
  const reviewer = points.find((p) => p.y === 1)
  assert.equal(reviewer.members[0].name, 'leo')
  assert.equal(reviewer.members[0].rows[0].fact, 'Reviewed PR')
})
