import assert from 'node:assert/strict'
import test from 'node:test'
import { codeModel } from '../src/domains/workspace/code/projection.ts'
import { domainMap, architectureMap, moduleOverview } from '../src/domains/workspace/code/architectureMap.ts'
import { moduleInput, moduleModels, addModuleModels } from '../src/domains/workspace/code/moduleAnalysis.ts'
import { neighborhood } from '../src/domains/workspace/code/discovery.ts'
import { moduleFlow } from '../src/domains/workspace/code/moduleFlow.ts'
import { mapFlow } from '../src/design-system/mapFlow.ts'

const file = (path, symbols) => ({
  path,
  owners: ['private-owner'],
  symbols,
  imports: [],
  unresolved: 0,
  partial: false,
})
const row = (id, name, fields = [], overrides = {}) => ({
  id,
  name,
  kind: 'type',
  line: 1,
  column: 1,
  test: false,
  calls: [],
  fields,
  source: 'private-body',
  ...overrides,
})
const graph = { agent: 'codex', nodes: [], links: [], sampled: 0, commit: 'abc' }
const checkout = {
  commit: 'abc',
  files: [
    file('src/domains/orders/domain.ts', [
      row(
        0,
        'Order',
        [
          {
            name: 'payment',
            owner: 0,
            line: 1,
            optional: false,
            reference: 'Payment',
            value: 'private-value',
          },
        ],
        { calls: [2] },
      ),
      row(1, 'Payment'),
      row(3, 'Test', [], { test: true }),
    ]),
    file('src/domains/shop/domain.ts', [row(2, 'Store')]),
    file('src/domains/utils/run.ts', [row(4, 'run', [], { kind: 'function' })]),
  ],
}
const model = codeModel(checkout)
const moduleId = 'module:src/domains/orders'
const sample = moduleInput(graph, model, moduleId)
const node = (name, id) => ({ name, kind: 'Domain model', summary: 'A business entity', evidence: [id] })
const pair = { from: 0, to: 1, field: 'payment', relation: 'has', confidence: 'high' }
const proposed = { nodes: [node('Order', 0), node('Payment', 1)], links: [pair] }
const result = addModuleModels(graph, sample, JSON.stringify(proposed))

test('module overview counts local links and collapses reciprocal and repeated cross-module links', () => {
  const map = architectureMap(
    {
      ...result,
      nodes: [...result.nodes, node('Store', 2), { ...node('Workflow', 4), kind: 'Workflow' }],
      links: [pair, { from: 0, to: 2 }, { from: 1, to: 2 }, { from: 2, to: 1 }, { from: 3, to: 0 }],
    },
    model,
  )
  const overview = moduleOverview(map, model)
  assert.deepEqual(
    overview.nodes.map((n) => n.label),
    ['Orders · 2', 'Shop · 1'],
  )
  assert.deepEqual(overview.links, [{ from: moduleId, to: 'module:src/domains/shop' }])
  assert.equal(overview.counts.get(overview.links[0]), 3)
  assert.equal(overview.across, 3)
  assert.deepEqual(overview.groups.get(moduleId), {
    models: ['Order', 'Payment'],
    internal: 1,
    incoming: 1,
    outgoing: 2,
  })
  assert.equal(
    domainMap(map, undefined, moduleModels(result, map.symbols, model.entries.get(moduleId))).links.length,
    1,
  )
})

test('a module Sankey retains both directions and the field behind each band', () => {
  const graph = {
    ...result,
    nodes: [...result.nodes, node('Store', 2), node('Other', 4)],
    links: [
      pair,
      { ...pair, to: 2, field: 'store' },
      { ...pair, from: 2, to: 0, field: 'orders', relation: 'contains' },
      { ...pair, from: 3 },
    ],
  }
  const map = architectureMap(graph, model)
  const orders = model.entries.get(moduleId)
  const shop = model.entries.get('module:src/domains/shop')
  const both = moduleFlow(graph, map, model, orders, shop)
  assert.deepEqual(both.flow.stages, ['Orders', 'Shop'])
  assert.deepEqual(both.evidence, graph.links.slice(1, 3))
  assert.deepEqual(both.ids, new Set([0, 2]))
  const chart = mapFlow(both.nodes, both.links, both.flow, 640, 400, 1)
  assert.equal(chart.positions.get('0').level, 0)
  assert.equal(chart.positions.get('2').level, 1)
  assert.notEqual(chart.lanes[0].d, chart.lanes[1].d)
  assert.equal(chart.edges.get(0).label, 'has →')
  assert.equal(chart.edges.get(1).label, '← contains')
  assert.deepEqual(moduleFlow(graph, map, model, shop, orders).evidence, both.evidence)
})

test('module overview includes isolated modules and counts every model before layout limits', () => {
  const nodes = Array.from({ length: 190 }, (_, i) => node('Order ' + i, 0))
  const overview = moduleOverview(
    architectureMap({ ...graph, nodes: [...nodes, node('Store', 2)] }, model),
    model,
  )
  assert.deepEqual(
    overview.nodes.map((n) => n.label),
    ['Orders · 190', 'Shop · 1'],
  )
  assert.equal(overview.links.length, 0)
})

test('module analysis starts from an empty map with only local production declarations and fields', () => {
  assert.deepEqual(
    sample.context.symbols.map((s) => s[0]),
    [0, 1],
  )
  assert.deepEqual(sample.context.symbols[0][4], [])
  assert.deepEqual(sample.context.fields[0], [['payment', 'Payment', false, null]])
  assert.doesNotMatch(JSON.stringify(sample.context), /private-|Test|Store|shop/)
  assert.equal(result.nodes.length, 2)
  assert.equal(result.sampled, 2)
  assert.deepEqual(result.links, [pair])
  assert.throws(() => moduleInput(graph, model, 'module:src/domains/utils'))
  assert.throws(() => moduleInput(graph, model, 'invalid'))
})
test('module mapping preserves existing work and can connect previously discovered models without duplicates', () => {
  const old = { ...result, nodes: [...result.nodes, node('Store', 2)], links: [] }
  const input = moduleInput(old, model, moduleId)
  assert.equal(input.context.known.length, 2)
  const next = addModuleModels(old, input, JSON.stringify({ nodes: [], links: [pair] }))
  assert.deepEqual(next.nodes, old.nodes)
  assert.deepEqual(moduleInput(next, model, moduleId).context.existingPairs, [[0, 1]])
  assert.equal(addModuleModels(next, input, '{"nodes":[],"links":[]}'), next)
  for (const link of [pair, { ...pair, to: 2 }, { ...pair, field: 'typo', from: 1, to: 0 }]) {
    assert.throws(() => addModuleModels(next, input, JSON.stringify({ nodes: [], links: [link] })))
  }
  const map = architectureMap(next, model)
  const mod = model.entries.get(moduleId)
  const ids = moduleModels(next, map.symbols, mod)
  assert.deepEqual(
    domainMap(map, undefined, ids).nodes.map((n) => n.id),
    ['0', '1'],
  )
  const local = neighborhood(next, model, map.symbols, 0, undefined, true, mod)
  assert.doesNotMatch(JSON.stringify(local.context), /Store|shop/)
})
test('out-of-scope, fabricated and non-model proposals fail together', () => {
  for (const edit of [
    (r) => (r.nodes[0].evidence = [2]),
    (r) => (r.nodes[1].kind = 'Data'),
    (r) => (r.links[0].field = 'missing'),
    (r) => (r.nodes[0].evidence = [0, 1]),
  ]) {
    const reply = structuredClone(proposed)
    edit(reply)
    assert.throws(() => addModuleModels(graph, sample, JSON.stringify(reply)))
  }
  assert.equal(graph.nodes.length, 0)
})
test('large modules can be sampled in bounded pages without dropping declarations', () => {
  const many = Array.from({ length: 139 }, (_, i) =>
    row(
      i,
      'Model' + i,
      Array.from({ length: 32 }, (_, j) => ({
        name: 'field' + j,
        owner: i,
        optional: false,
        reference: 'AnotherModel',
      })),
    ),
  )
  const m = codeModel({ ...checkout, files: [file('src/domains/orders/types.ts', many)] })
  const ids = []
  while (ids.length < many.length) {
    const page = moduleInput(graph, m, moduleId, ids.length)
    assert.ok(JSON.stringify(page.context).length <= 11400)
    assert.ok(page.sent.size > 0 && page.sent.size <= 48)
    ids.push(...page.sent)
  }
  assert.deepEqual(
    ids,
    many.map((s) => s.id),
  )
})
