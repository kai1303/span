import test from 'node:test'
import assert from 'node:assert/strict'
import { overviewData } from '../src/domains/insights/overviewData.ts'
import { insightView } from '../src/domains/insights/view.ts'
import { followUp } from '../src/domains/insights/moveRules.ts'
import { investmentFlow } from '../src/domains/insights/investment.ts'

const today = '2026-12-27'
const range = insightView('insights', '', today)
const task = (id, fields = {}) => ({
  id,
  kind: 'issue',
  title: id,
  status: 'Completed',
  projectId: 'p',
  owner: 'a',
  updated: +new Date(today + 'T19:30'),
  labels: ['Feature'],
  ...fields,
})
const earlier = +new Date('2026-12-20T23:59')
const active = { status: 'In Progress', target: '2026-12-23' }

test('allocation counts completed tasks once, separates ambiguous tags and respects incident links', () => {
  const items = [
    task('a', { labels: ['bug', 'Bug fix'] }),
    task('b', { labels: ['Tech-debt'] }),
    task('c', { labels: ['feature', 'bug'] }),
    task('d', { labels: ['backend'] }),
    task('e', { labels: ['Maintenance'] }),
    task('f', { sourceId: 'i' }),
    task('i', { kind: 'incident' }),
    task('g'),
    task('decision', { kind: 'decision' }),
    task('open', active),
    task('canceled', { status: 'Canceled' }),
    task('prior', { completedAt: earlier }),
  ]
  const { allocation } = overviewData(items, range, today)
  assert.equal(allocation.current.length, 7)
  assert.deepEqual(
    allocation.previous.map((r) => r.id),
    ['prior'],
  )
  assert.deepEqual(Object.fromEntries(allocation.groups.map((g) => [g.label, g.current.map((r) => r.id)])), {
    Features: ['g'],
    'Bug fixes': ['a'],
    'Technical debt': ['b'],
    Maintenance: ['e'],
    Incidents: ['f'],
    Unclassified: ['c', 'd'],
  })
  assert.equal(allocation.groups[0].priorShare, 100)
  assert.equal(allocation.groups[0].share, 100 / 7)
  assert.deepEqual(
    investmentFlow(allocation, [])
      .map((p) => p.id)
      .sort(),
    ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
  )
})
test('project, owner and privacy boundaries apply to both periods and every recommendation', () => {
  const items = [
    task('safe', active),
    task('p', { kind: 'project', title: 'Gateway' }),
    task('wrong', { ...active, owner: 'b' }),
    task('elsewhere', { ...active, projectId: 'q' }),
    task('hidden', { kind: 'growth' }),
    task('private', { sourceId: 'hidden' }),
    task('private-open', { ...active, sourceId: 'hidden' }),
    task('orphan', { sourceId: 'missing' }),
    task('past', { owner: 'b', completedAt: earlier }),
  ]
  const { allocation, moves } = overviewData(items, range, today, 'p', 'a')
  assert.equal(allocation.groups[0].priorShare, undefined)
  assert.equal(allocation.groups[0].share, undefined)
  assert.deepEqual(
    moves.flatMap((m) => m.rows.map((r) => r.id)),
    ['safe'],
  )
  const draft = followUp(moves[0])
  assert.equal(draft.projectId, 'p')
  assert.match(draft.body, /safe/)
  assert.doesNotMatch(draft.body, /private|wrong|hidden/)
  assert.deepEqual(overviewData([], range, today).moves, [])
})
test('historical windows exclude live risks and overdue work and retain prior evidence for changes', () => {
  const past = insightView('insights', 'from=2026-12-14&to=2026-12-20', today)
  const rows = [
    task('risk', { ...active, kind: 'risk', health: 'High' }),
    task('open', active),
    task('late', { target: '2026-12-17', completedAt: earlier }),
    task('early', { target: '2026-12-13', completedAt: +new Date('2026-12-13T13:00') }),
  ]
  const { moves } = overviewData(rows, past, today)
  assert.equal(moves.length, 1)
  assert.deepEqual(
    moves[0].rows.map((r) => r.id),
    ['late', 'early'],
  )
  assert.match(moves[0].reason, /100%.*0%/)
  assert.equal(overviewData(rows, range, today).moves[0].id, 'risks')
})

test('bug share needs a real baseline, two fixes and at least ten percentage points of growth', () => {
  const week = (count, bugs, old) =>
    Array.from({ length: count }, (_, i) =>
      task((old ? 'last' : 'now') + i, {
        labels: [i < bugs ? 'bug' : 'feature'],
        completedAt: old ? earlier : undefined,
      }),
    )
  const fixes = (rows) => overviewData(rows, range, today).moves.find((m) => m.id === 'fixes')
  const current = week(10, 2, false)
  assert.equal(fixes(current), undefined)
  assert.equal(fixes([...week(2, 1, false), ...week(10, 1, true)]), undefined)
  assert.equal(fixes([...current, ...week(9, 1, true)]), undefined)
  assert.equal(fixes([...current, ...week(10, 1, true)]).rows.length, 3)
})
