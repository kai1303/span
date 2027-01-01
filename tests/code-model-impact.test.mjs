import assert from 'node:assert/strict'
import test from 'node:test'
import { changeImpact } from '../src/domains/workspace/code/graph.ts'
import { codeModel } from '../src/domains/workspace/code/projection.ts'
import { architectureMap } from '../src/domains/workspace/code/architectureMap.ts'
import { modelImpact, impactMap } from '../src/domains/workspace/code/modelImpact.ts'
import { mapFlow } from '../src/design-system/mapFlow.ts'

function fixture(size, links) {
  const nodes = Array.from({ length: size }, (_, id) => ({
    name: 'Model ' + id,
    kind: 'Domain model',
    evidence: [id],
  }))
  const files = nodes.map(({ name }, id) => ({
    path: 'src/domains/' + (id % 2 ? 'orders' : 'payments') + '/' + id + '.ts',
    symbols: [{ id, name, line: 1, column: 1, calls: [], fields: [{ name: 'ref', owner: id, line: 2 }] }],
    imports: [],
  }))
  const graph = {
    nodes,
    links: links.map(([from, to, field = 'ref']) => ({
      from,
      to,
      field,
      relation: 'uses',
      confidence: 'medium',
    })),
  }
  const model = codeModel({ files })
  return { graph, model }
}

test('impact traverses incoming field evidence across modules once and keeps a shortest chain through cycles', () => {
  const { graph, model } = fixture(9, [
    [0, 6],
    [1, 0],
    [2, 0],
    [3, 1],
    [3, 2],
    [4, 3],
    [1, 4],
    [2, 1],
    [5, 4],
    [7, 0, 'madeUp'],
    [8, 0],
  ])
  graph.nodes[8].kind = 'Workflow'
  const map = architectureMap(graph, model)
  const result = modelImpact(graph, map, 0)
  assert.deepEqual(
    result.direct.map((r) => r.id),
    [1, 2],
  )
  assert.deepEqual(
    result.indirect.map((r) => r.id),
    [3, 4, 5],
  )
  assert.deepEqual(result.modules, new Set(['Orders', 'Payments']))
  assert.deepEqual(
    result.rows.at(-1).chain.map((l) => l.from),
    [1, 3, 4, 5],
  )
  const chart = impactMap(map, result)
  assert.equal(chart.links.length, 5)
  assert.equal(chart.links[0].from, '0')
  assert.equal(chart.links[0].to, '1')
  assert.equal(chart.visible[0].link, graph.links[1])
  assert.equal(chart.flow.stageById.get('5'), 4)
  for (const width of [340, 800]) {
    const flow = mapFlow(chart.nodes, chart.links, chart.flow, width, 420, 1)
    assert.equal(flow.positions.size, 6)
    assert.ok(flow.lanes.every((l) => !l.loop && !l.d.includes('NaN')))
  }
  assert.deepEqual(changeImpact(model.incoming, model.layers.Symbols[0].id), [])
})
test('a model with only outgoing references has no known dependents', () => {
  const { graph, model } = fixture(2, [[0, 1]])
  const map = architectureMap(graph, model)
  const result = modelImpact(graph, map, 0)
  assert.equal(result.rows.length, 0)
  assert.equal(impactMap(map, result).flow, undefined)
})
test('the complete impact list survives depth and canvas limits', () => {
  for (const chain of [true, false]) {
    const { graph, model } = fixture(
      73,
      Array.from({ length: 72 }, (_, i) => [i + 1, chain ? i : 0]),
    )
    const map = architectureMap(graph, model)
    const result = modelImpact(graph, map, 0)
    const chart = impactMap(map, result)
    assert.equal(result.rows.length, 72)
    assert.equal(chart.total, 73)
    assert.equal(chart.nodes.length, chain ? 5 : 60)
    assert.equal(chart.links.length, chart.nodes.length - 1)
  }
})
