import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import {
  riskRegister,
  dependencyGroups,
  escalation,
  followUp,
} from '../src/domains/delivery/risks/riskReview.ts'
import { filterRisks, initial, sortRisks } from '../src/domains/delivery/risks/riskFilters.ts'

const today = '2026-12-26'
function fixture(kind, id, fields = {}) {
  return { ...draftItem(kind), id, title: id, status: 'In Progress', ...fields }
}
const target = fixture('project', 'Checkout')
const source = fixture('project', 'Gateway')
const lead = fixture('person', 'Leo')
const external = fixture('risk', 'Provider', {
  category: 'Dependency',
  projectId: target.id,
  owner: lead.id,
  health: 'High',
  target: '2026-12-28',
})
const upstream = fixture('risk', 'API rollout', {
  category: 'Dependency',
  projectId: target.id,
  sourceId: source.id,
  target: today,
})
const critical = fixture('risk', 'Outage', { projectId: source.id, health: 'Critical', target: '2026-12-24' })
const done = fixture('risk', 'Resolved', {
  category: 'Dependency',
  health: 'High',
  status: 'Completed',
  target: '2026-12-22',
})
const items = [target, source, lead, external, upstream, critical, done]
const rows = riskRegister(items, today)
const view = (filters = {}, layout = 'List') => filterRisks(rows, { ...initial, ...filters }, layout)
const ids = (result) => result.visible.map((r) => r.item.id)

test('open review counts exclude closed records and overdue excludes today', () => {
  assert.deepEqual(
    view().tabs.map((t) => t.count),
    [4, 3, 2, 2, 1],
  )
  assert.deepEqual(ids(view({ scope: 'overdue' })), [critical.id])
  const completed = view({ scope: 'all', status: 'Completed' })
  assert.deepEqual(
    completed.tabs.map((t) => t.count),
    [1, 0, 0, 0, 0],
  )
  assert.deepEqual(ids(completed), [done.id])
})

test('search, severity, owner and affected project combine across all layouts', () => {
  for (const layout of ['List', 'Board', 'Dependency map']) {
    const filtered = view({ owner: lead.id, project: target.id, query: 'PROVI', severity: 'High' }, layout)
    assert.deepEqual(ids(filtered), [external.id])
    assert.equal(filtered.tabs.find((t) => t.key === 'open').count, filtered.visible.length)
    assert.equal(view({ severity: 'Low' }, layout).visible.length, 0)
  }
  assert.deepEqual(ids(view({ project: source.id }, 'Dependency map')), [upstream.id])
  assert.deepEqual(ids(view({ owner: '-' })), [upstream.id, critical.id])
})

test('map joins upstream and external blockers to the affected project, excluding plain risks', () => {
  const result = view({}, 'Dependency map')
  assert.equal(result.total, 3)
  const groups = dependencyGroups(view().visible)
  assert.equal(groups.length, 1)
  assert.equal(groups[0].project, target)
  assert.deepEqual(
    groups[0].edges.map((e) => e.source),
    ['External dependency', source.title],
  )
  assert.equal(groups[0].edges[1].upstream, source)
  const closed = riskRegister([target, { ...source, status: 'Completed' }, upstream], today)
  assert.equal(closed[0].open, false)
  assert.equal(closed[0].relation, 'Linked to')
  assert.equal(filterRisks(closed, initial, 'Dependency map').visible.length, 0)
})

test('severity escalation stops at Critical and never reopens closed work', () => {
  assert.deepEqual(rows.map(escalation), ['Critical', 'High', undefined, undefined])
  assert.deepEqual(
    sortRisks(view().visible, { key: 'severity', descending: true }).map((r) => r.item.id),
    [critical.id, external.id, upstream.id],
  )
  assert.deepEqual(
    sortRisks(view().visible, { key: 'due', descending: false }).map((r) => r.item.id),
    [critical.id, upstream.id, external.id],
  )
})

test('scheduled reviews use linked open tasks and preserve the original risk deadline', () => {
  const preset = followUp(external, true)
  assert.equal(preset.projectId, target.id)
  assert.equal(preset.owner, lead.id)
  assert.equal(preset.sourceId, external.id)
  assert.equal(preset.target, undefined)
  const review = fixture('issue', 'Review', { ...preset, target: today })
  const old = { ...review, id: 'closed', status: 'Completed', target: '2026-12-20' }
  const task = fixture('issue', 'Call', { ...followUp(external), target: '2026-12-25' })
  const [row] = riskRegister([...items, task, old, review], today)
  assert.equal(row.review, review)
  assert.deepEqual(row.followUps, [task, review])
  assert.equal(row.item.target, '2026-12-28')
})
