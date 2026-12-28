import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assessment, projectHealth, roadmap, validate, unresolved } from '../src/domains/delivery/domain.ts'
import { projectPreview } from '../src/domains/delivery/projectPreviewData.ts'
import { draftItem } from '../src/workspace.ts'
const today = '2026-12-26'
const before = '2026-12-25'
const project = (id) => ({ ...draftItem('project'), id, title: id, status: 'In Progress' })
const a = project('a'),
  b = project('b'),
  c = project('c')
const risk = (overrides = {}) => ({
  ...draftItem('risk', false, a.id),
  health: 'Medium',
  category: 'Risk',
  ...overrides,
})
const depends = (from, to) => risk({ projectId: from.id, sourceId: to.id, category: 'Dependency' })

test('project preview separates open work, unresolved risks and upcoming deadlines by local day', () => {
  const target = { ...a, target: '2027-01-01' }
  const task = { ...draftItem('issue', false, a.id), target: today }
  const rows = [
    target,
    { ...b, status: 'Completed' },
    depends(a, b),
    { ...task, id: 'undated', target: '' },
    { ...task, id: 'yesterday', target: before },
    { ...task, id: 'closed', status: 'Completed' },
    { ...task, id: 'unrelated', projectId: b.id },
    { ...task, id: 'withdrawn', status: 'Canceled' },
    risk({ id: 'low', health: 'Low', target: '2026-12-27' }),
    risk({ id: 'critical', health: 'Critical', target: before }),
    { ...task, id: 'commitment', kind: 'commitment', target: '2026-12-28' },
    { ...task, id: 'decision', kind: 'decision', target: '2026-12-29' },
    task,
  ]
  const result = projectPreview(target, rows, today)
  const ids = (list) => list.map((row) => row.id)
  assert.equal(result.health, projectHealth(target, rows, today))
  assert.deepEqual(ids(result.tasks), ['yesterday', task.id, 'undated'])
  assert.deepEqual(ids(result.risks), ['critical', 'low'])
  assert.deepEqual(ids(result.deadlines), [task.id, 'low', 'commitment', 'decision', target.id])
  assert.deepEqual(projectPreview(c, rows, today).deadlines, [])
})

test('health reflects only open linked work and excludes canceled tasks from progress', () => {
  const task = { ...draftItem('issue', false, a.id), target: before }
  const linked = [
    task,
    { ...task, id: 'done', status: 'Completed' },
    { ...task, id: 'no', status: 'Canceled' },
    risk({ health: 'Critical', projectId: b.id }),
    risk({ health: 'Critical', status: 'Completed' }),
  ]
  const result = assessment(a, linked, today)
  assert.equal(result.health, 'At risk')
  assert.equal(result.signals.length, 1)
  assert.equal(result.complete, 1)
  assert.equal(result.total, 2)
  assert.equal(projectHealth(a, linked.slice(1), today), 'On track')
})
test('health surfaces the most serious reason and never hides an overdue commitment', () => {
  const commitment = { ...draftItem('commitment', false, a.id), target: before }
  const result = assessment({ ...a, health: 'At risk' }, [risk(), commitment], today)
  assert.equal(result.health, 'Off track')
  assert.equal(result.signals[0].subject.id, commitment.id)
  assert.equal(projectHealth(a, [{ ...commitment, target: today }], today), 'On track')
  assert.equal(projectHealth({ ...a, target: before }, [], today), 'Off track')
  assert.equal(projectHealth(a, [risk({ health: 'Critical' })], today), 'Off track')
  assert.equal(projectHealth(a, [risk({ health: 'High', target: before })], today), 'Off track')
  assert.equal(projectHealth(a, [risk({ health: 'Low' })], today), 'On track')
})
test('a completed upstream project clears exposure and a canceled one escalates it', () => {
  const dependency = depends(a, b)
  const complete = [dependency, { ...b, status: 'Completed' }]
  assert.equal(unresolved(dependency, complete), false)
  assert.equal(projectHealth(a, complete, today), 'On track')
  assert.equal(projectHealth(a, [dependency, { ...b, status: 'Canceled' }], today), 'Off track')
  assert.equal(projectHealth(a, [dependency, { ...b, target: before }], today), 'Off track')
})
test('dependency cycles, invalid project references and inverted dates are rejected', () => {
  const items = [a, b, c, depends(a, b), depends(b, c)]
  assert.throws(() => validate(depends(c, a), items), /cycle/)
  assert.throws(() => validate(depends(c, c), items), /cycle/)
  assert.throws(() => validate(depends(a, project('missing')), items), /upstream/)
  assert.throws(() => validate({ ...a, start: today, target: before }, items), /Target/)
  assert.doesNotThrow(() => validate(depends(a, c), items))
  assert.doesNotThrow(() =>
    validate(depends(c, a), [...items.slice(0, -1), { ...items.at(-1), status: 'Completed' }]),
  )
})
test('roadmap clips inclusive dates across year boundaries and keeps undated work separate', () => {
  const plan = roadmap(
    [
      { ...a, start: before, target: '2027-01-04' },
      { ...b, target: '2027-01-24' },
      c,
      { ...project('later'), start: '2027-01-25' },
      { ...project('canceled'), status: 'Canceled' },
    ],
    today,
    30,
  )
  assert.equal(plan.lanes.length, 2)
  assert.equal(plan.lanes[0].left, 0)
  assert.equal(plan.lanes[0].width, 1000 / 30)
  assert.equal(plan.lanes[1].width, 100 / 30)
  assert.deepEqual(plan.undated, [c])
  assert.equal(new Date(plan.ticks.at(-1)).toISOString().slice(0, 10), '2027-01-24')
})
test('a critical risk propagates through open project dependencies until resolved', () => {
  const links = [a, b, c, depends(a, b), depends(b, c)]
  const blocker = risk({ projectId: c.id, health: 'Critical' })
  assert.equal(projectHealth(a, [...links, blocker], today), 'Off track')
  assert.equal(projectHealth(a, [...links, { ...blocker, status: 'Completed' }], today), 'At risk')
  assert.equal(projectHealth(a, [...links, depends(c, a)], today), 'At risk')
})
