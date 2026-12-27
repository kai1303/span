import test from 'node:test'
import assert from 'node:assert/strict'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { moveDay, parseDay } from '../src/design-system/dates.ts'
import { sankeyLayout, flowSelection } from '../src/design-system/home/sankey.ts'
import { workFlow } from '../src/domains/insights/workFlow.ts'

const { items } = exampleData()
const today = items.find((r) => r.id === 'stand').start
test('Sankey conserves all work on both sides of every project and every ribbon opens its exact records', () => {
  const { paths, rows } = workFlow(items, today, 7)
  const chart = sankeyLayout(paths)
  const ids = rows.map((r) => r.id).sort()
  for (const group of [...chart.stages, ...chart.bands]) {
    assert.deepEqual(group.flatMap((b) => b.ids).sort(), ids)
    for (const b of group) assert.equal(flowSelection(chart, b.key), b)
  }
  for (const block of chart.stages[1]) {
    assert.ok(Math.abs(block.size - block.incoming) < 1e-8)
    assert.ok(Math.abs(block.size - block.outgoing) < 1e-8)
  }
  const due = chart.bands[1].find(
    (r) => r.source.node.id === 'project:migrate' && r.target.node.id === 'today',
  )
  assert.deepEqual(due.ids.sort(), ['review', 'rollout'])
})
test('distribution uses current open work and only eligible completions in the selected window', () => {
  const work = items.find((r) => r.id === 'review')
  const rows = [
    work,
    { ...work, id: 'canceled', status: 'Canceled' },
    { ...work, id: 'old', status: 'Completed', completedAt: parseDay(moveDay(today, -7)).getTime() },
    ...items.filter((i) => i.id === 'one'),
    { ...work, id: 'sensitive', sourceId: 'one' },
  ]
  assert.deepEqual(
    workFlow(rows, today, 7).rows.map((r) => r.id),
    ['review'],
  )
  assert.equal(workFlow(rows, today, 30).completed, 1)
  assert.equal(sankeyLayout([]).bands.flat().length, 0)
})
test('high project counts are grouped and missing project links keep their own totals', () => {
  const base = items.find((r) => r.id === 'review')
  const rows = Array.from({ length: 10 }, (_, i) => [
    { kind: 'project', title: 'Project ' + i, id: 'p' + i },
    { ...base, id: 't' + i, projectId: 'p' + i },
  ]).flat()
  const { paths } = workFlow([...rows, base], today, 7)
  const middle = sankeyLayout(paths).stages[1]
  assert.equal(middle.find((b) => b.node.id === 'other').ids.length, 5)
  assert.equal(middle.find((b) => b.node.id === 'none').ids.length, 1)
  assert.equal(middle.length, 7)
})
