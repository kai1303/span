import test from 'node:test'
import assert from 'node:assert/strict'
import { flowSelection, sankeyLayout } from '../src/design-system/home/sankey.ts'
import { priorityDelivery } from '../src/domains/insights/priorityDelivery.ts'
import { alignmentTrend } from '../src/domains/insights/alignment.ts'
import { homeMoves, overviewData } from '../src/domains/insights/overviewData.ts'
import { insightView } from '../src/domains/insights/view.ts'
import { draftItem } from '../src/workspace.ts'

const today = '2027-01-06'
const range = insightView('insights', '', today)
const at = (day) => new Date(day + 'T23:59:59').getTime()
const task = (id, props = {}) => ({
  ...draftItem('issue'),
  id,
  title: id,
  status: 'Completed',
  completedAt: at(today),
  updated: at(today),
  labels: ['Feature'],
  ...props,
})
const objective = { ...draftItem('objective'), id: 'o', title: 'Reliable payments' }
const project = { ...draftItem('project'), id: 'p', title: 'Payments', objectiveId: 'o' }
const ids = (rows) => rows.map((r) => r.id)

test('alignment is independent of investment, labels override links and every task counts once', () => {
  const records = [
    objective,
    project,
    task('inherited', { projectId: 'p' }),
    task('direct', { objectiveId: 'o' }),
    task('manual', { labels: ['Feature', 'ON_roadmap'] }),
    task('override', { projectId: 'p', labels: ['Feature', ' off-roadmap '] }),
    task('conflict', { projectId: 'p', labels: ['Feature', 'On roadmap', 'Off roadmap'] }),
    task('missing'),
    task('stale', { objectiveId: 'gone', projectId: 'p' }),
    task('decision', { kind: 'decision' }),
    task('open', { status: 'In Progress' }),
  ]
  const before = structuredClone(records)
  const {
    alignment: {
      groups: [on, off, unknown],
      evidence,
      breakdown,
    },
    allocation,
  } = overviewData(records, range, today)
  assert.deepEqual(ids(on.current), ['inherited', 'direct', 'manual'])
  assert.deepEqual(ids(off.current), ['override'])
  assert.deepEqual(ids(unknown.current), ['conflict', 'missing', 'stale'])
  assert.equal(on.share, 300 / 7)
  assert.equal(on.priorShare, undefined)
  assert.equal(allocation.groups[0].share, 100)
  assert.equal(evidence.get('inherited').reason, 'Project objective · Reliable payments')
  assert.equal(evidence.get('override').reason, 'Task label')
  assert.equal(breakdown.find((p) => p.id === 'p').share, 25)
  assert.deepEqual(records, before)
})

test('canceled and private links cannot count as objectives or expose titles', () => {
  const records = [
    objective,
    { ...project, status: 'Canceled' },
    { ...objective, id: 'old', status: 'Canceled' },
    { ...draftItem('growth'), id: 'private' },
    { ...objective, id: 'hidden', sourceId: 'private', title: 'Private goal' },
    task('canceled', { projectId: 'p' }),
    task('old-link', { objectiveId: 'old' }),
    task('hidden-link', { objectiveId: 'hidden' }),
    task('followup', { sourceId: 'hidden', labels: ['Off roadmap'] }),
  ]
  const { groups, evidence, breakdown } = overviewData(records, range, today).alignment
  assert.deepEqual(ids(groups[2].current), ['canceled', 'old-link', 'hidden-link'])
  assert.equal(evidence.size, 3)
  assert.equal(breakdown[0].project, undefined)
  assert.equal(evidence.get('hidden-link').reason, 'Objective unavailable')
})

test('filters and local period boundaries apply to both periods and all trend buckets', () => {
  const done = (id, date, props = {}) =>
    task(id, { owner: 'amy', projectId: 'p', completedAt: at(date), ...props })
  const records = [
    project,
    objective,
    done('first', range.from),
    done('last', today),
    done('legacy', today, { completedAt: undefined, updated: at('2027-01-02') }),
    done('prior', '2026-12-30', { labels: ['Off roadmap'] }),
    done('too early', '2026-12-23'),
    done('tomorrow', '2027-01-07'),
    done('other', today, { owner: 'ben' }),
    done('elsewhere', today, { projectId: '' }),
  ]
  const { alignment } = overviewData(records, range, today, 'p', 'amy')
  const bars = alignmentTrend(range, alignment)
  assert.equal(bars.length, 7)
  assert.equal(bars[0].values.on, 1)
  assert.equal(bars[1].rows.length, 0)
  assert.equal(bars.at(-1).values.on, 1)
  assert.deepEqual(ids(bars.flatMap((b) => b.rows)), ['first', 'legacy', 'last'])
  assert.equal(alignment.groups[0].share, 100)
  assert.equal(alignment.groups[1].priorShare, 100)
  const empty = overviewData(records, range, today, 'p', 'nobody').alignment
  assert.ok(empty.groups.every((g) => g.share === undefined && g.priorShare === undefined))
  const custom = insightView('insights', 'from=2026-12-23&to=2027-01-06', today)
  const weeks = alignmentTrend(custom, overviewData(records, custom, today, 'p', 'amy').alignment)
  assert.deepEqual(
    weeks.map((w) => w.rows.length),
    [1, 3, 1],
  )
  assert.equal(weeks.at(-1).label, today)
})

test('Next Moves requires two explicit exceptions and a ten-point increase with a prior period', () => {
  const off = { labels: ['Off roadmap', 'Maintenance'] }
  const current = Array.from({ length: 10 }, (_, i) => task('now' + i, i < 2 ? off : {}))
  const prior = Array.from({ length: 10 }, (_, i) =>
    task('prev' + i, { completedAt: at('2026-12-25'), ...(i === 0 ? off : {}) }),
  )
  const find = (records) => homeMoves(records, range, today).find((m) => m.id === 'alignment')
  assert.equal(find(current), undefined)
  assert.equal(find([...current.slice(1), ...prior]), undefined)
  assert.equal(find([...current, ...prior.slice(0, 9)]), undefined)
  const move = find([...current, ...prior])
  assert.deepEqual(ids(move.rows), ['now0', 'now1', 'prev0'])
  assert.deepEqual(
    move,
    overviewData([...current, ...prior], range, today).moves.find((m) => m.id === 'alignment'),
  )
})

test('priority paths preserve task counts and keep missing priority distinct from missing links', () => {
  const records = [
    objective,
    { ...project, priority: 'High' },
    task('urgent', { projectId: 'p', priority: 'Urgent' }),
    task('off', { projectId: 'p', priority: 'High', labels: ['Off roadmap'] }),
    task('unmapped', { priority: 'High' }),
    task('unset', { projectId: 'p', labels: ['Urgent'] }),
    task('low', { priority: 'Low' }),
    task('mid', { priority: 'Medium', objectiveId: 'o' }),
  ]
  const data = overviewData(records, range, today)
  const all = priorityDelivery(data, 'all', false)
  const layout = sankeyLayout(all.paths)
  for (const stage of [...layout.stages, ...layout.bands]) {
    assert.deepEqual(stage.flatMap((node) => node.ids).sort(), ids(all.rows).sort())
  }
  const band = layout.bands[1].find((b) => b.label === 'High → Off roadmap')
  assert.deepEqual(flowSelection(layout, band.key).ids, ['off'])
  assert.equal(all.share, 50)
  assert.equal(all.comparisonShare, undefined)
  assert.deepEqual(ids(priorityDelivery(data, 'none', false).rows), ['unset'])
  assert.deepEqual(ids(priorityDelivery(data, 'Low', false).rows), ['low'])
  assert.equal(priorityDelivery(data, 'High', false).share, 0)
  assert.equal(priorityDelivery(data, 'top', false).share, 100 / 3)
})

test('priority comparisons respect scope, privacy, completion dates and later priority edits', () => {
  const high = { priority: 'High', owner: 'amy', projectId: 'p' }
  const prior = task('prior', { ...high, completedAt: at('2026-12-30') })
  const records = [
    objective,
    project,
    { ...draftItem('growth'), id: 'private' },
    prior,
    task('private-task', { ...high, sourceId: 'private' }),
    task('elsewhere', { ...high, projectId: '' }),
    task('other', { ...high, owner: 'ben' }),
    task('canceled', { ...high, status: 'Canceled' }),
    task('decision', { ...high, kind: 'decision' }),
  ]
  const data = () => overviewData(records, range, today, 'p', 'amy')
  const current = priorityDelivery(data(), 'all', false)
  assert.deepEqual(current.paths, [])
  assert.equal(current.share, undefined)
  assert.equal(current.comparisonShare, 100)
  assert.deepEqual(ids(priorityDelivery(data(), 'top', true).rows), ['prior'])
  prior.priority = 'Medium'
  assert.equal(priorityDelivery(data(), 'top', true).share, undefined)
  assert.deepEqual(ids(priorityDelivery(data(), 'Medium', true).rows), ['prior'])
})
