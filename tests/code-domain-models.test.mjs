import assert from 'node:assert/strict'
import test from 'node:test'
import { codeModel } from '../src/domains/workspace/code/projection.ts'
import { demoCode } from '../src/domains/workspace/code/sample.ts'
import {
  exampleMap,
  exampleModels,
  exampleRelationships,
  exampleDiscovery,
} from '../src/domains/workspace/code/exampleArchitecture.ts'
import { snapshot, decodeMap } from '../src/domains/workspace/code/understanding.ts'
import { architectureMap, domainMap } from '../src/domains/workspace/code/architectureMap.ts'
import { modelInput, addModels } from '../src/domains/workspace/code/domainModels.ts'
import { relationshipInput, addRelationships } from '../src/domains/workspace/code/modelRelationships.ts'
import { neighborhood, expand } from '../src/domains/workspace/code/discovery.ts'

const model = codeModel(demoCode)
const input = snapshot(demoCode, model)
const graph = decodeMap(exampleMap(), input, 'codex', demoCode.commit)
const scan = modelInput(graph, model)
test('model discovery is additive and anchors inferred relationships to indexed evidence', () => {
  const text = exampleModels(graph)
  const next = addModels(graph, scan, text)
  assert.deepEqual(next.nodes.slice(0, 8), graph.nodes)
  assert.deepEqual(next.links.slice(0, graph.links.length), graph.links)
  const map = architectureMap(next, model)
  assert.equal(next.nodes[8].confirmed, false)
  assert.deepEqual(map.modelsBySymbol.get(24), [8])
  assert.deepEqual(map.modelsBySymbol.get(0), [8])
  assert.equal(map.support(next.links.at(-1)), 'Inferred model relationship')
  assert.throws(() => modelInput(next, model), /No additional/)
  assert.equal(addModels(graph, scan, '{"nodes":[],"links":[]}'), graph)
})
test('no detached, duplicate, ungrounded or unrelated model additions', () => {
  for (const edit of [
    (g) => (g.nodes[0].evidence = [0]),
    (g) => (g.nodes[0].evidence = [9999]),
    (g) => (g.nodes[0].kind = 'Service'),
    (g) => g.nodes.push({ ...g.nodes[0], name: 'Other' }),
    (g) => (g.links = []),
    (g) => (g.links[0].to = 6),
  ]) {
    const data = JSON.parse(exampleModels(graph))
    edit(data)
    assert.throws(() => addModels(graph, scan, JSON.stringify(data)))
  }
  for (const change of [{ test: true }, { kind: 'function' }]) {
    const bad = structuredClone(demoCode)
    for (const symbol of bad.files.flatMap((file) => file.symbols))
      if (symbol.id >= 24) Object.assign(symbol, change)
    assert.throws(() => modelInput(graph, codeModel(bad)), /No additional/)
  }
})
test('both builds and zoom discovery can propose models from local declarations', () => {
  const response = JSON.parse(exampleModels(graph))
  const next = decodeMap(JSON.stringify({ ...response, links: [] }), input, 'codex', demoCode.commit)
  assert.equal(next.nodes[0].kind, 'Domain model')
  const { symbols } = architectureMap(graph, model)
  const local = neighborhood(graph, model, symbols, 4, symbols.get(12))
  assert.ok(local.sent.has(24))
  response.nodes[0].evidence = [24, 12]
  response.nodes = response.nodes.slice(0, 1)
  response.links = response.links.slice(2)
  assert.equal(expand(graph, local, JSON.stringify(response)).nodes.at(-1).name, 'Order')
  response.nodes[0].evidence = [12]
  assert.throws(() => expand(graph, local, JSON.stringify(response)))
})
test('large model scans are bounded and exclude source, test data, owners and hidden metadata', () => {
  const base = demoCode.files.find((f) => f.symbols.some((s) => s.id === 24))
  const files = Array.from({ length: 1000 }, (_, i) => ({
    ...base,
    path: 'src/model-' + i + '.ts',
    owners: ['private-owner'],
    symbols: [{ ...base.symbols.at(-1), id: i, name: 'Account' + i, source: 'private-body' }],
  }))
  const { context, sent } = modelInput(graph, codeModel({ ...demoCode, files }))
  assert.ok(sent.size > 10 && sent.size <= 80)
  assert.ok(JSON.stringify(context).length <= 11400)
  assert.doesNotMatch(JSON.stringify(context), /private-|owners/)
})

const models = addModels(graph, scan, exampleModels(graph))
const fields = relationshipInput(models, architectureMap(models, model).symbols, 9)
test('relationships bind an exact source field to two sampled model IDs, preserving earlier discoveries', () => {
  assert.deepEqual(
    fields.models.map((m) => m.id),
    [9, 8],
  )
  assert.deepEqual(fields.models[1].fields, [['payment', 'Payment', false, null]])
  const next = addRelationships(models, fields, exampleRelationships(models))
  assert.equal(next.nodes, models.nodes)
  assert.deepEqual(next.links.slice(0, -1), models.links)
  assert.deepEqual(next.links.at(-1), {
    from: 8,
    to: 9,
    field: 'payment',
    relation: 'has',
    confidence: 'high',
  })
  const again = relationshipInput(next, architectureMap(next, model).symbols)
  assert.deepEqual(again.known, [[8, 9]])
  assert.equal(addRelationships(next, again, exampleRelationships(next)), next)
  assert.throws(() => addRelationships(next, again, exampleRelationships(models)))
  const valid = next.links.at(-1)
  for (const change of [
    { from: 9, to: 8 },
    { from: 0 },
    { to: 0 },
    { field: 'missing' },
    { field: undefined },
    { to: 8 },
    { confidence: 'sure' },
  ]) {
    assert.throws(() =>
      addRelationships(models, fields, JSON.stringify({ links: [{ ...valid, ...change }] })),
    )
  }
  assert.throws(() =>
    addRelationships(models, { ...fields, models: fields.models.slice(1) }, exampleRelationships(models)),
  )
  assert.throws(() => addRelationships(models, fields, '{"nodes":[{}],"links":[]}'))
})
test('model field samples include inherited references and prioritize the focused model within a bounded request', () => {
  const symbols = new Map(architectureMap(models, model).symbols)
  const base = symbols.get(24)
  const nodes = Array.from({ length: 200 }, (_, i) => {
    const id = 100 + i
    symbols.set(id, {
      ...base,
      name: 'Activity' + i,
      symbol: {
        ...base.symbol,
        id,
        fields: [{ name: 'serviceId', owner: 24, optional: false, value: 'private-data' }],
      },
      file: { path: 'src/' + 'module/'.repeat(50) + i + '.ts', owners: ['private-owner'] },
    })
    return { ...models.nodes[8], name: 'Activity' + i, evidence: [id] }
  })
  const sample = relationshipInput({ ...models, nodes, links: [] }, symbols, 199)
  assert.equal(sample.models[0].id, 199)
  assert.deepEqual(sample.models[0].fields, [['serviceId', null, false, 'Order']])
  assert.ok(JSON.stringify(sample).length <= 11400)
  assert.doesNotMatch(JSON.stringify(sample), /private-|owners/)
})

test('rebuilding preserves field citations across ID changes only while both declarations stay unchanged', () => {
  const linked = addRelationships(models, fields, exampleRelationships(models))
  const anchors = Object.fromEntries(
    model.layers.Symbols.map(({ file, symbol: s }) => [s.id, [file.path, s.name, s.kind, s.line, s.column]]),
  )
  const rebuild = (fingerprints) => {
    const previous = { graph: linked, anchors, fingerprints }
    const next = snapshot(demoCode, model, previous)
    return decodeMap(
      JSON.stringify({ nodes: linked.nodes.slice(8).reverse(), links: [] }),
      next,
      'codex',
      demoCode.commit,
    )
  }
  const result = rebuild({})
  assert.deepEqual(result.links, [{ from: 1, to: 0, relation: 'has', field: 'payment', confidence: 'high' }])
  assert.deepEqual(rebuild({ 'src/storage/store.ts': 'changed' }).links, [])
  assert.deepEqual(rebuild({ 'src/payments/card.ts': 'changed' }).links, [])
})

test('zoom from records to Order discovers Payment through a typed field, also in reverse', () => {
  const { symbols } = architectureMap(graph, model)
  const first = neighborhood(graph, model, symbols, 4)
  const order = expand(graph, first, exampleDiscovery(graph, 4, first.sent))
  assert.equal(order.nodes[8].name, 'Order')
  const second = neighborhood(order, model, symbols, 8)
  assert.ok(second.sent.has(25))
  assert.deepEqual(second.context.fields[24], [['payment', 'Payment', false, null]])
  const next = expand(order, second, exampleDiscovery(order, 8, second.sent))
  assert.equal(next.nodes[9].name, 'Payment')
  assert.equal(next.links.at(-1).field, 'payment')
  assert.equal(next.links.at(-1).from, 8)
  const back = neighborhood(models, model, symbols, 9, symbols.get(25))
  assert.deepEqual(back.context.fields[24], second.context.fields[24])
  const added = expand(models, back, JSON.stringify({ nodes: [], links: [next.links.at(-1)] }))
  assert.deepEqual(added.links.at(-1), next.links.at(-1))
  assert.equal(expand(next, second, '{"nodes":[],"links":[]}'), next)
})
test('one symbol zoom can add a model pair but a missing, misplaced or unrelated citation rejects the batch', () => {
  const { symbols } = architectureMap(graph, model)
  const input = neighborhood(graph, model, symbols, 0, symbols.get(0))
  const proposed = {
    nodes: models.nodes.slice(8).map((n) => ({ ...n, evidence: [n.evidence[0]] })),
    links: [
      { from: 0, to: 8, relation: 'creates', confidence: 'high' },
      { from: 8, to: 9, relation: 'has', field: 'payment', confidence: 'high' },
    ],
  }
  const next = expand(graph, input, JSON.stringify(proposed))
  assert.equal(next.links.at(-1).field, 'payment')
  assert.equal(next.nodes.length, graph.nodes.length + 2)
  for (const edit of [
    (r) => delete r.links[1].field,
    (r) => (r.links[1].field = 'bogus'),
    (r) => Object.assign(r.links[1], { from: 9, to: 8 }),
    (r) => (r.links[0].field = 'payment'),
    (r) => r.links.shift(),
    (r) => (r.nodes[1].kind = 'Data'),
  ]) {
    const invalid = structuredClone(proposed)
    edit(invalid)
    assert.throws(() => expand(graph, input, JSON.stringify(invalid)))
  }
  assert.equal(graph.nodes.length, 8)
})
test('zoom metadata stays bounded and excludes values, private source and test fields', () => {
  const index = structuredClone(demoCode)
  for (const file of index.files) {
    for (const symbol of file.symbols) {
      if (symbol.id === 24 || symbol.test) {
        symbol.fields = Array.from({ length: 32 }, (_, i) => ({
          name: (symbol.test ? 'private-test' : 'x'.repeat(96)) + i,
          owner: symbol.id,
          reference: 'R'.repeat(96),
          optional: true,
          value: 'private-value',
        }))
      }
    }
  }
  const m = codeModel(index)
  const input = neighborhood(graph, m, architectureMap(graph, m).symbols, 0)
  assert.ok(input.context.fields[24].length)
  assert.ok(JSON.stringify(input.context).length <= 11400)
  assert.doesNotMatch(JSON.stringify(input.context), /private-|owners/)
})

test('domain view keeps original model IDs, isolated nodes and both directions, excluding concepts and symbols', () => {
  const linked = addRelationships(models, fields, exampleRelationships(models))
  const extra = {
    ...linked,
    nodes: [...linked.nodes, ...Array(20).fill(graph.nodes[0]), { ...models.nodes[8], name: 'Standalone' }],
    links: [...linked.links, { from: 9, to: 8, relation: 'covers', confidence: 'medium' }],
  }
  const map = architectureMap(extra, model)
  const all = domainMap(map)
  assert.deepEqual(
    all.nodes.map((n) => n.id),
    ['8', '9', '30'],
  )
  assert.deepEqual(
    all.links.map((l) => [l.from, l.to]),
    [
      ['8', '9'],
      ['9', '8'],
    ],
  )
  const detail = domainMap(map, 8)
  assert.deepEqual(
    detail.nodes.map((n) => n.id),
    ['8', '9'],
  )
  assert.deepEqual(detail.links, all.links)
  assert.deepEqual(
    domainMap(map, 30).nodes.map((n) => n.label),
    ['Standalone'],
  )
  assert.equal(domainMap(architectureMap(graph, model)).nodes.length, 0)
})
test('domain-only zoom accepts supported model links and refuses workflow additions or links', () => {
  const { symbols } = architectureMap(models, model)
  const input = neighborhood(models, model, symbols, 8, undefined, true)
  const field = JSON.parse(exampleRelationships(models)).links[0]
  assert.equal(input.context.modelsOnly, true)
  assert.equal(
    expand(models, input, JSON.stringify({ nodes: [], links: [field] })).links.at(-1).field,
    'payment',
  )
  const link = { from: 8, to: 0, confidence: 'medium', relation: 'starts' }
  assert.throws(() => expand(models, input, JSON.stringify({ nodes: [], links: [field, link] })))
  assert.throws(() =>
    expand(
      models,
      input,
      JSON.stringify({
        nodes: [{ ...graph.nodes[0], name: 'Another workflow', evidence: [24] }],
        links: [{ ...link, to: 10 }],
      }),
    ),
  )
})
test('the domain graph keeps a focus beyond the network limit and omits dangling links', () => {
  const nodes = Array.from({ length: 220 }, (_, i) => ({ ...models.nodes[8], name: 'Model ' + i }))
  const links = nodes
    .slice(1)
    .map((_, from) => ({ from, to: 219, relation: 'refers to', confidence: 'high' }))
  const map = architectureMap({ ...graph, nodes, links }, model)
  for (const projection of [domainMap(map), domainMap(map, 219)]) {
    const visible = new Set(projection.nodes.map((n) => n.id))
    assert.equal(visible.size, 180)
    assert.equal(projection.total, 220)
    assert.ok(projection.links.every((l) => visible.has(l.from) && visible.has(l.to)))
  }
  assert.ok(domainMap(map, 219).nodes.some((n) => n.id === '219'))
})
