import test from 'node:test'
import assert from 'node:assert/strict'
import { homeMoves, overviewData } from '../src/domains/insights/overviewData.ts'
import { deadlineEvidence } from '../src/domains/insights/predictability.ts'
import { datedTrend } from '../src/domains/insights/completionTrend.ts'
import { insightView } from '../src/domains/insights/view.ts'
import { draftItem } from '../src/workspace.ts'

const today = '2027-01-03'
const range = insightView('insights', '', today)
const row = (id, target, extra = {}) => ({
  ...draftItem('issue'),
  id,
  title: id,
  status: 'In Progress',
  projectId: 'p',
  owner: 'amy',
  target,
  ...extra,
})
const done = (id, due, day) =>
  row(id, due, {
    status: 'Completed',
    completedAt: day ? +new Date(day + 'T23:59:59') : undefined,
    updated: +new Date(today + 'T09:00'),
  })
const ids = (rows) => rows.map((r) => r.id)
const byGroup = (period) => Object.fromEntries(period.groups.map((g) => [g.key, ids(g.current)]))
const alert = (moves) => moves.find((m) => m.id === 'deadlines')

test('deadline cohorts use due dates across year boundaries and retain unresolved misses', () => {
  const items = [
    done('early', range.from, '2026-12-20'),
    done('on', '2027-01-02', '2027-01-02'),
    done('late', '2027-01-01', today),
    row('open', '2027-01-02', { kind: 'commitment' }),
    row('pending', today, { kind: 'decision' }),
    done('unknown', '2026-12-31'),
    done('prior', '2026-12-27', '2026-12-28'),
    done('undated', '', today),
    row('canceled', today, { status: 'Canceled' }),
  ]
  const {
    forecast: { current, previous },
  } = overviewData(items, range, today)
  assert.deepEqual(byGroup(current), {
    met: ['early', 'on'],
    late: ['late'],
    overdue: ['open'],
    pending: ['pending'],
    unknown: ['unknown'],
  })
  assert.equal(current.total, 4)
  assert.equal(current.rate, 50)
  assert.equal(previous.rate, 0)
  assert.deepEqual(ids(previous.rows), ['prior'])
  const bars = datedTrend(range, current.groups, (r) => r.target)
  assert.equal(bars[0].values.met, 1)
  assert.equal(bars.at(-1).values.pending, 1)
  assert.deepEqual(ids(bars.flatMap((b) => b.rows)).sort(), ids(current.rows).sort())
  assert.match(deadlineEvidence(items[5], today), /Completion date missing/)
})

test('the outlook flags only blocked work or unstarted work due today or tomorrow, with shared Home evidence', () => {
  const items = [
    row('tomorrow', '2027-01-04', { status: 'Planned' }),
    row('today', today, { status: 'Backlog', kind: 'decision' }),
    row('later', '2027-01-05', { status: 'Planned' }),
    row('blocked', '2027-01-09', { labels: [' BLOCKED '], kind: 'commitment' }),
    row('started', today),
    row('outside', '2027-01-10', { labels: ['Blocked'] }),
    row('missed', '2027-01-02', { labels: ['Blocked'] }),
    done('finished', today, '2026-12-27'),
    done('now', today, today),
    done('old', today, '2026-12-26'),
    done('unknown', today),
    row('private', today, { kind: 'growth' }),
    row('hidden', today, { sourceId: 'private', labels: ['Blocked'] }),
    row('canceled', today, { status: 'Canceled', labels: ['Blocked'] }),
  ]
  const {
    forecast: { upcoming, recent },
    moves,
  } = overviewData(items, range, today)
  assert.deepEqual(byGroup(upcoming), {
    flagged: ['today', 'tomorrow', 'blocked'],
    other: ['started', 'later'],
  })
  assert.deepEqual(ids(recent), ['finished'])
  assert.deepEqual(alert(homeMoves(items, range, today)), alert(moves))
  assert.deepEqual(alert(moves).rows, upcoming.flagged)
  assert.match(deadlineEvidence(items[0], today), /Not started/)
  assert.match(deadlineEvidence(items[3], today), /Blocked/)
  assert.equal(alert(homeMoves([items[4]], range, today)), undefined)
})

test('project, owner and historical windows scope evidence, comparisons and alerts', () => {
  const items = [
    row('flag', today, { status: 'Planned' }),
    row('elsewhere', today, { status: 'Planned', projectId: 'q' }),
    row('other', today, { status: 'Planned', owner: 'bob' }),
    done('other-finished', range.from, range.from),
  ]
  const { forecast, moves } = overviewData(items, range, today, 'p', 'amy')
  assert.deepEqual(ids(forecast.upcoming.rows), ['flag'])
  assert.deepEqual(ids(alert(moves).rows), ['flag'])
  const past = insightView('insights', 'from=2026-12-26&to=2026-12-31', today)
  const historical = overviewData(items, past, today)
  assert.equal(historical.forecast.upcoming, undefined)
  assert.deepEqual(historical.forecast.recent, [])
  assert.equal(alert(historical.moves), undefined)
  assert.equal(alert(homeMoves(items, past, today)), undefined)
  const empty = overviewData([items[0], done('unknown', today)], range, today).forecast
  assert.equal(empty.current.rate, undefined)
  assert.equal(empty.previous.rate, undefined)
  assert.equal(empty.current.total, 0)
})
