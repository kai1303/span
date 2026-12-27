import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { pages, readRoute, routeFor, sidebarLinks, pagePath } from '../src/shell/navigation.ts'
import {
  portfolio,
  initial,
  matches,
  totals,
  realized,
  allocation,
} from '../src/domains/strategy/dashboard/portfolio.ts'
import { progressSeries } from '../src/domains/strategy/dashboard/series.ts'
import { validate } from '../src/domains/strategy/domain.ts'

const day = '2026-12-26'
const goal = {
  ...draftItem('objective'),
  title: 'Reliability',
  baseline: 3,
  value: 2,
  goal: 1,
  start: '2026-10-01',
  target: '2027-01-12',
}
const plan = {
  ...draftItem('strategy'),
  title: 'Failover',
  objectiveId: goal.id,
  baseline: 20000,
  value: 48000,
  unit: 'USD',
  target: '2027-01-12',
}
const spend = { ...draftItem('budget'), title: 'Infra', unit: 'USD', goal: 40000, value: 28500 }
const seats = { ...draftItem('budget'), title: 'Hiring', category: 'Headcount', value: 7, goal: 8 }
const items = [goal, plan, spend, seats]
test('one navigation destination with old section and detail links', () => {
  assert.deepEqual(
    pages.filter((p) => p.group === 'Strategy').map((p) => p.key),
    ['strategy'],
  )
  for (const [key, item] of [
    ['objectives', goal],
    ['strategy', plan],
    ['budget', spend],
  ]) {
    const { page } = readRoute('#/' + key)
    assert.equal(page.key, 'strategy')
    assert.equal(page.strategySection, item.kind)
    assert.equal(readRoute('#/' + key + '/' + item.id).id, item.id)
    assert.equal(readRoute('#/' + routeFor(item, page)).id, item.id)
  }
  assert.equal(readRoute('#/strategy?tab=budget').page.strategySection, 'budget')
})
test('search, quarter, and status scope the same records as the charts', () => {
  const index = portfolio(items, day)
  const run = (patch) => matches(index, { ...initial, ...patch })
  assert.deepEqual(run({ query: 'Reliability', period: 'Q1 2027' }), [goal, plan])
  for (const query of ['140%', '48000', '48,000', '48K']) assert.deepEqual(run({ query }), [plan])
  assert.deepEqual(run({ query: 'USD' }), [plan, spend])
  assert.deepEqual(run({ status: 'Completed' }), [])
  assert.equal(totals(run({ query: 'Engineering' }), 'USD').roi, undefined)
  assert.deepEqual(run({ period: 'Undated' }), [spend, seats])
})
test('returns are cost weighted, with currencies and seats separate', () => {
  const rows = [
    ...items,
    { ...plan, id: 'b', baseline: 10000, value: 0 },
    { ...plan, id: 'c', unit: 'EUR' },
    { ...plan, id: 'd', status: 'Canceled' },
  ]
  const report = totals(rows, 'USD')
  assert.equal(report.roi, 60)
  assert.equal(report.progress, 50)
  assert.equal(report.capacity.remaining, 1)
  assert.equal(report.funds.remaining, 11500)
  assert.equal(totals(rows, 'EUR').roi, 140)
  assert.deepEqual(allocation(report.plans, portfolio(rows, day).links), [
    { label: 'Reliability', value: 30000 },
  ])
  assert.equal(realized(plan), undefined)
  assert.equal(realized({ ...plan, actualCost: 10, actualBenefit: 0 }), -100)
  for (const patch of [
    { actualCost: 0, actualBenefit: 1 },
    { actualCost: 1 },
    { actualBenefit: 0 },
    { effortDays: -1 },
  ])
    assert.throws(() => validate({ ...plan, ...patch }, []))
})
test('the chart omits unknown history and normalizes decreasing key results', () => {
  assert.deepEqual(progressSeries(goal, day).points, [{ date: day, value: 50 }])
  const row = {
    ...goal,
    history: [{ date: '2026-10-04', value: 3 }],
    keyResults: [
      {
        id: 'a',
        title: 'Speed',
        baseline: 0,
        goal: 10,
        value: 10,
        history: [{ date: '2026-11-05', value: 5 }],
      },
    ],
  }
  const { points, guide } = progressSeries(row, day)
  assert.deepEqual(points, [
    { date: '2026-11-05', value: 25 },
    { date: day, value: 75 },
  ])
  assert.equal(guide[0].value, 0)
  assert.equal(guide.at(-1).value, 100)
})

test('Strategy has four sidebar destinations and preserves old record URLs', () => {
  const links = sidebarLinks('Strategy')
  assert.deepEqual(
    links.map((link) => link.label),
    ['Overview', 'Objectives & OKRs', 'Initiatives', 'Budget & headcount'],
  )
  assert.equal(new Set(links.map((link) => link.path)).size, 4)
  for (const link of links) {
    const { page, id } = readRoute('#/' + link.path)
    assert.equal(id, undefined)
    assert.equal(pagePath(page), link.path)
    assert.equal(page.group, 'Strategy')
    assert.equal(links.filter((item) => item.path === pagePath(page)).length, 1)
  }
  for (const [path, index] of [
    ['objectives', 1],
    ['strategy/plan', 2],
    ['budget', 3],
    ['objectives/goal', 1],
    ['budget/spend', 3],
  ]) {
    assert.equal(pagePath(readRoute('#/' + path).page), links[index].path)
  }
})
