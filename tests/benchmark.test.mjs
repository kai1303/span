import test from 'node:test'
import assert from 'node:assert/strict'
import { benchmark, dimensions } from '../src/domains/insights/benchmark.ts'
import { flowData } from '../src/domains/insights/flowData.ts'
import { hour } from '../src/domains/insights/flowTypes.ts'
import { overviewData } from '../src/domains/insights/overviewData.ts'
import { insightView } from '../src/domains/insights/view.ts'

const today = '2026-12-27'
const range = insightView('insights', '', today)
const now = +new Date(today + 'T18:00')
const prior = +new Date('2026-12-20T23:59')
const task = (id, labels = [], fields = {}) => ({
  id,
  title: id,
  kind: 'issue',
  status: 'Completed',
  projectId: 'a',
  owner: 'member',
  completedAt: now,
  updated: now,
  labels,
  ...fields,
})
const projects = ['a', 'b'].map((id) => ({ id, kind: 'project', title: id, status: 'In Progress' }))
function build(records, history = {}, project = '', owner = '') {
  const data = overviewData(records, range, today, project, owner)
  const flow = flowData(records, history, [], range, now, project, owner)
  return (dimension = 'Projects') => benchmark(data, flow, dimension)
}

test('all tasks pool records across projects, preserving zero cycles, missing dates and prior samples', () => {
  const records = [
    ...projects,
    task('fast', ['Bug'], { target: today }),
    task('slow', ['Feature'], { target: '2026-12-26' }),
    task('other', ['Feature'], { projectId: 'b', target: today }),
    task('untimed'),
    task('before', ['Maintenance'], { completedAt: prior }),
  ]
  const history = Object.fromEntries(
    [
      ['fast', 0],
      ['slow', 4],
      ['other', 20],
      ['before', 9],
    ].map(([id, duration]) => {
      const at = id === 'before' ? prior : now
      return [
        id,
        [
          [at - duration * hour, 'In Progress'],
          [at, 'Completed'],
        ],
      ]
    }),
  )
  const { total, rows } = build(records, history)()
  assert.equal(total.current.Tasks.value, 4)
  assert.equal(total.current['Cycle time'].value, 4 * hour)
  assert.equal(total.current['Cycle time'].rows.length, 3)
  assert.equal(rows[0].current['Cycle time'].value, 2 * hour)
  assert.equal(total.previous['Cycle time'].value, 9 * hour)
  assert.equal(total.current['On time'].value, 200 / 3)
  assert.equal(total.previous['On time'].value, undefined)
  assert.equal(total.current.Repairs.value, 25)
  assert.equal(total.current.Repairs.unknown, 1)
})

test('each dimension accounts for each completion once, keeping missing links and prior-only groups', () => {
  const records = [
    ...projects,
    task('first', ['Bug', 'On roadmap']),
    task('second', ['Maintenance', 'Bug'], { projectId: 'missing' }),
    task('third', ['Off roadmap'], { projectId: 'b', completedAt: prior }),
    task('fix', [], { sourceId: 'outage' }),
    { id: 'outage', kind: 'incident' },
  ]
  const get = build(records)
  for (const dimension of dimensions) {
    const { total, rows } = get(dimension)
    for (const period of ['current', 'previous'])
      assert.deepEqual(
        rows.flatMap((g) => g[period].Tasks.rows.map((r) => r.id)).sort(),
        total[period].Tasks.rows.map((r) => r.id).sort(),
      )
    assert.equal(total.current['On roadmap'].count, 1)
    assert.equal(total.current.Repairs.count, 2)
  }
  assert.equal(get().rows.find((r) => r.id === 'unmapped').current.Repairs.value, undefined)
  assert.equal(get('Categories').rows.find((r) => r.label === 'Incidents').current.Tasks.value, 1)
  const priorOnly = get().rows.find((r) => r.label === 'b')
  assert.equal(priorOnly.current.Tasks.value, 0)
  assert.equal(priorOnly.previous.Tasks.value, 1)
  assert.equal(priorOnly.previous.Reopened.value, undefined)
})

test('both sides respect owner, project, date and privacy filters including indirect private descendants', () => {
  const records = [
    ...projects,
    task('public'),
    task('earlier', [], { completedAt: prior }),
    task('outside', [], { completedAt: +new Date('2026-12-13T23:59') }),
    task('different', [], { projectId: 'b' }),
    task('owner', [], { owner: 'another', completedAt: prior }),
    { id: 'note', kind: 'growth' },
    task('private', [], { sourceId: 'note' }),
    task('descendant', [], { sourceId: 'private', completedAt: prior }),
    task('cancelled', [], { status: 'Canceled' }),
  ]
  const result = build(records, {}, 'a', 'member')()
  assert.deepEqual(
    result.total.current.Tasks.rows.map((r) => r.id),
    ['public'],
  )
  assert.deepEqual(
    result.total.previous.Tasks.rows.map((r) => r.id),
    ['earlier'],
  )
  assert.deepEqual([...result.category.keys()], ['public', 'earlier'])
  const empty = build([], {})()
  assert.deepEqual(empty.rows, [])
  assert.equal(empty.total.current['Cycle time'].value, undefined)
  assert.equal(empty.total.current.Reopened.value, undefined)
})

test('reopen share counts a repeated reopening once and excludes untimed work regardless of labels', () => {
  const events = ['In Progress', 'Completed', 'In Progress', 'Completed', 'In Progress', 'Completed'].map(
    (stage, i) => [now - (5 - i) * hour, stage],
  )
  const records = [task('repeat'), task('once'), task('untimed')]
  const history = { repeat: events, once: events.slice(-2) }
  const get = (records) => build(records, history)().total.current
  const current = get(records)
  assert.equal(current.Reopened.value, 50)
  assert.equal(current.Reopened.count, 1)
  assert.deepEqual(
    current.Reopened.rows.map((r) => r.id),
    ['repeat', 'once'],
  )
  const labeled = get(records.map((r) => ({ ...r, labels: ['Human-only', 'Agent-led'] })))
  assert.deepEqual(
    Object.values(labeled).map((m) => m.value),
    Object.values(current).map((m) => m.value),
  )
  assert.ok(!Object.hasOwn(labeled, 'AI use'))
})
