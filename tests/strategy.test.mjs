import test from 'node:test'
import assert from 'node:assert/strict'
import { allocations, objectiveProgress, investmentReturn, validate } from '../src/domains/strategy/domain.ts'

test('OKRs allow lower targets as well as increases and clamp progress', () => {
  assert.equal(objectiveProgress({ baseline: 200, value: 125, goal: 100 }), 75)
  assert.equal(objectiveProgress({ baseline: 3, value: 5, goal: 7 }), 50)
  assert.equal(objectiveProgress({ baseline: 20, value: 15, goal: 30 }), 0)
  assert.equal(objectiveProgress({ baseline: 200, value: 90, goal: 100 }), 100)
  assert.equal(objectiveProgress({ baseline: 0, value: 0, goal: 0 }), undefined)
  assert.throws(() => validate({ kind: 'objective', baseline: 5, value: 4, goal: 5 }, []))
})
test('investment cases allow losses and distinguish unestimated from zero cost', () => {
  assert.equal(investmentReturn({ baseline: 1200, value: 1800 }), 50)
  assert.equal(investmentReturn({ baseline: 250, value: 200 }), -20)
  assert.equal(investmentReturn({ baseline: 0, value: 500 }), undefined)
  assert.doesNotThrow(() => validate({ kind: 'strategy' }, []))
  assert.throws(() => validate({ kind: 'strategy', baseline: 0, value: 100 }, []))
})
test('budget rollups separate currencies and headcount, ignoring canceled items', () => {
  const line = { kind: 'budget', category: 'Spend', value: 80, goal: 100 }
  assert.deepEqual(
    allocations([
      line,
      { ...line, unit: 'usd' },
      { ...line, unit: 'eur' },
      { ...line, status: 'Canceled' },
      { ...line, category: 'Headcount', value: 5, goal: 4 },
    ]),
    [
      { unit: 'USD', actual: 160, approved: 200, remaining: 40 },
      { unit: 'EUR', actual: 80, approved: 100, remaining: 20 },
      { unit: 'seats', actual: 5, approved: 4, remaining: -1 },
    ],
  )
  assert.throws(() => validate({ ...line, category: 'Headcount', value: 2.5 }, []))
  assert.throws(() => validate({ ...line, goal: -1 }, []))
})

import { draftItem } from '../src/workspace.ts'
import { healthFor, objectiveRows, measurements } from '../src/domains/strategy/objectives/model.ts'
import {
  filterObjectives,
  healthTabs,
  byHealth,
  initial,
  quarters,
} from '../src/domains/strategy/objectives/filters.ts'

const today = '2026-12-26'
const obj = {
  ...draftItem('objective'),
  title: 'Reduce checkout failures',
  resultTitle: 'Failure rate',
  start: '2026-11-08',
  target: '2027-02-04',
  baseline: 3,
  value: 2.1,
  goal: 1,
  unit: '%',
  status: 'In Progress',
}
test('objective health compares actual progress with elapsed time separately from delivery risk', () => {
  const project = {
    ...draftItem('project'),
    objectiveId: obj.id,
    title: 'Payment migration',
    health: 'Off track',
  }
  const index = objectiveRows([obj, project], today)
  const detail = index.details.get(obj.id)
  assert.equal(detail.health, 'At risk')
  assert.equal(detail.score, 45)
  assert.equal(detail.expected, 55)
  assert.equal(detail.risks[0].health, 'Off track')
  assert.deepEqual(measurements(detail.keys[0]), ['3%', '2.1%', '1%'])
  assert.equal(healthFor({ ...obj, value: 1.5 }, today), 'On track')
  assert.equal(healthFor({ ...obj, value: 2.5 }, today), 'Behind')
  assert.equal(healthFor({ ...obj, value: 1.1 }, obj.target), 'Behind')
  assert.equal(healthFor({ ...obj, value: 1 }, today), 'Completed')
  assert.equal(healthFor({ ...obj, status: 'Canceled' }, today), 'Canceled')
  assert.equal(healthFor({ ...obj, start: '' }, today), 'Unassessed')
  assert.equal(healthFor(obj, '2026-11-07'), 'Unassessed')
})

test('search and filters include linked records and derive all counts from the matching objectives', () => {
  const owner = { ...draftItem('person'), title: 'Jordan' }
  const project = { ...draftItem('project'), title: 'Payment migration', objectiveId: obj.id }
  const second = {
    ...obj,
    id: 'coverage',
    title: 'Increase coverage',
    resultTitle: 'Tests',
    owner: owner.id,
    value: 1,
    status: 'Completed',
  }
  const index = objectiveRows([obj, project, second, owner], today)
  const run = (patch) => filterObjectives(index, { ...initial, ...patch })
  assert.deepEqual(quarters(obj), ['Q4 2026', 'Q1 2027'])
  assert.deepEqual(quarters({ ...obj, start: '', target: '' }), ['Undated'])
  assert.deepEqual(run({ query: ' PAYMENT Migration ', period: 'Q1 2027', owner: '-', health: 'At risk' }), [
    obj,
  ])
  assert.deepEqual(run({ query: 'failure rate' }), [obj])
  assert.deepEqual(run({ query: 'Jordan', status: 'Completed' }), [second])
  assert.deepEqual(run({ status: 'Completed', owner: '-' }), [])
  assert.deepEqual(run({ period: 'Q3 2026' }), [])
  assert.deepEqual(
    healthTabs(run({ query: 'Engineering' }), index).map((t) => t.count),
    [0, 0, 0, 0, 0],
  )
  assert.deepEqual(
    healthTabs(run({ query: 'payment migration' }), index).map((t) => t.count),
    [1, 0, 1, 0, 0],
  )
  assert.deepEqual(byHealth(run({}), index, 'Completed'), [second])
})
test('key results have equal weight, clamp separately, and require distinct targets and unique IDs', () => {
  const extra = { id: 'coverage', title: 'Test coverage', baseline: 20, value: 90, goal: 80 }
  const item = { ...obj, keyResults: [extra] }
  assert.equal(objectiveProgress(item), 73)
  assert.equal(objectiveProgress({ ...item, value: 4 }), 50)
  assert.equal(objectiveProgress({ ...item, value: 1.001 }), 99)
  assert.equal(objectiveProgress({ ...item, value: 1 }), 100)
  assert.doesNotThrow(() => validate(item, []))
  for (const keyResults of [
    [extra, extra],
    [{ ...extra, goal: 20 }],
    [{ ...extra, title: ' ' }],
    [{ ...extra, value: undefined }],
  ]) {
    assert.throws(() => validate({ ...obj, keyResults }, []))
  }
})

test('the preview shows only unresolved project risks and supports search by risk and initiative', () => {
  const project = { ...draftItem('project'), objectiveId: obj.id, title: 'Migration' }
  const risk = { ...draftItem('risk'), projectId: project.id, title: 'Awaiting certification' }
  const done = { ...risk, id: 'done', title: 'Resolved risk', status: 'Completed' }
  const initiative = { ...draftItem('strategy'), objectiveId: obj.id, title: 'Automate failover' }
  const index = objectiveRows([obj, project, risk, done, initiative], today)
  assert.deepEqual(index.details.get(obj.id).blockers, [risk])
  assert.deepEqual(index.details.get(obj.id).initiatives, [initiative])
  for (const query of ['certification', 'failover'])
    assert.deepEqual(filterObjectives(index, { ...initial, query }), [obj])
  assert.deepEqual(filterObjectives(index, { ...initial, query: 'Resolved risk' }), [])
})
