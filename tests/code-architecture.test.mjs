import assert from 'node:assert/strict'
import test from 'node:test'
import { codeModel } from '../src/domains/workspace/code/projection.ts'
import { demoCode } from '../src/domains/workspace/code/sample.ts'
import { exampleMap } from '../src/domains/workspace/code/exampleArchitecture.ts'
import { decodeMap, decodeAnswer, snapshot } from '../src/domains/workspace/code/understanding.ts'
import { architectureMap, highlight, answerContext } from '../src/domains/workspace/code/architectureMap.ts'
const model = codeModel(demoCode)
const input = snapshot(demoCode, model)
const decode = (text) => decodeMap(text, input, 'codex', demoCode.commit)
const graph = decode(exampleMap())
test('the agent receives a bounded structural sample, without owner or body data', () => {
  const files = Array.from({ length: 1000 }, (_, i) => ({
    ...demoCode.files[0],
    path: 'modules/m' + i + '/main.ts',
    symbols: [{ ...demoCode.files[0].symbols[0], id: i, calls: [(i + 1) % 1000] }],
    body: 'private source',
    owners: ['@private'],
  }))
  const code = { ...demoCode, files }
  const snap = snapshot(code, codeModel(code))
  const data = JSON.stringify(snap.context)
  assert.ok(data.length < 12000)
  assert.ok(snap.sent.size < files.length && snap.sent.size > 10)
  assert.doesNotMatch(data, /private/)
  const proposed = JSON.parse(exampleMap())
  proposed.nodes[0].evidence = [99999]
  assert.throws(() => decodeMap(JSON.stringify(proposed), snap, 'codex', code.commit))
})
test('invalid agent output is rejected and confirmations are human only', () => {
  for (const edit of [
    (g) => (g.nodes = []),
    (g) => (g.nodes[0].evidence = [-1]),
    (g) => (g.nodes[0].evidence = []),
    (g) => (g.nodes[0].kind = 'unknown'),
    (g) => (g.nodes[1].name = g.nodes[0].name),
    (g) => (g.links[0].to = 24),
    (g) => (g.links[0].from = g.links[0].to),
    (g) => (g.links[0].confidence = 'certain'),
    (g) => g.links.push(g.links[0]),
  ]) {
    const candidate = JSON.parse(exampleMap())
    edit(candidate)
    assert.throws(() => decode(JSON.stringify(candidate)))
  }
  const sample = JSON.parse(exampleMap())
  sample.nodes[0].confirmed = true
  assert.equal(decode(JSON.stringify(sample)).nodes[0].confirmed, false)
  assert.throws(() => decode('I cannot help'))
  assert.throws(() => decodeAnswer('{"answer":"unknown","nodes":[99]}', graph))
})
test('direct calls and inferred relationships are distinct and an answer highlights only its cited subgraph', () => {
  const map = architectureMap(graph, model)
  assert.equal(map.support(graph.links[0]), 'Direct call')
  assert.equal(map.support({ from: 2, to: 6 }), 'Inferred')
  const answer = decodeAnswer('{"answer":"A refund calls Payments.","nodes":[5,2]}', graph)
  const selected = highlight(map.links, answer.nodes, false)
  assert.equal(selected.links.size, 1)
  assert.deepEqual([...selected.ids], ['5', '2'])
  const context = answerContext(graph, model, 5)
  assert.ok(JSON.stringify(context).length < 12000)
  assert.equal(context.selected, 5)
})
test('new commits remap confirmed concepts by unchanged source identity, never recycled numeric IDs', () => {
  const old = structuredClone(graph)
  old.nodes[0].confirmed = true
  old.nodes[0].summary = 'Reviewed order flow'
  const anchors = Object.fromEntries(
    model.layers.Symbols.map((row) => [
      row.symbol.id,
      [row.file.path, row.name, row.symbol.kind, row.symbol.line, row.symbol.column],
    ]),
  )
  const saved = {
    anchors,
    graph: old,
    fingerprints: Object.fromEntries(demoCode.files.map((f) => [f.path, 'same'])),
  }
  const files = demoCode.files.map((f) => ({
    ...f,
    fingerprint: 'same',
    symbols: f.symbols.map((s) => ({ ...s, id: s.id + 1, calls: s.calls.map((i) => i + 1) })),
  }))
  const code = { ...demoCode, commit: 'new', files }
  const next = snapshot(code, codeModel(code), saved)
  const response = JSON.parse(exampleMap())
  for (const n of response.nodes) n.evidence = n.evidence.map((i) => i + 1)
  const result = decodeMap(JSON.stringify(response), next, 'codex', 'new')
  assert.equal(result.nodes[0].summary, 'Reviewed order flow')
  assert.deepEqual(result.nodes[0].evidence, [1, 21, 17])
  files[0].fingerprint = 'different'
  const changed = snapshot(code, codeModel(code), saved)
  assert.equal(changed.context.changedFiles, 1)
  assert.equal(decodeMap(JSON.stringify(response), changed, 'codex', 'new').nodes[0].confirmed, false)
})

import { descend, conceptDetail, codeDetail } from '../src/domains/workspace/code/detail.ts'
test('zoom follows a concept into evidence, calls and callers, folding loops into the same path', () => {
  const map = architectureMap(graph, model)
  const step = conceptDetail(model, map, 0, graph.nodes[0].evidence)
  assert.ok(step.nodes.some((n) => n.label === 'Payments'))
  assert.ok(!step.nodes.some((n) => n.label === 'Payment gateway'))
  const submit = map.symbols.get(0)
  assert.ok(step.links.some((l) => l.to === submit.id && l.labels[0] === 'Implemented by'))
  const charge = map.symbols.get(8)
  const token = map.symbols.get(10)
  const details = codeDetail(model, submit, false)
  assert.ok(details.nodes.some((n) => n.id === charge.id && n.group === 'Calls'))
  assert.ok(!details.nodes.some((n) => n.id === token.id))
  const payment = codeDetail(model, charge, false)
  assert.ok(payment.nodes.some((n) => n.id === token.id))
  assert.ok(payment.nodes.some((n) => n.id === submit.id && n.group === 'Called by'))
  assert.ok(payment.links.every((l) => l.to === charge.id || l.from === charge.id))
  assert.deepEqual(descend(['0', submit.id, charge.id, token.id], submit.id), ['0', submit.id])
  assert.deepEqual(descend(['0'], submit.id), ['0', submit.id])
  assert.ok(codeDetail(model, model.layers.Modules[0], false).nodes.some((n) => n.id === submit.id))
})

import { neighborhood, expand } from '../src/domains/workspace/code/discovery.ts'
import { exampleDiscovery } from '../src/domains/workspace/code/exampleArchitecture.ts'

test('zoom discovery samples local callers, callees and nearby evidence without source or owners', () => {
  const { symbols } = architectureMap(graph, model)
  const { context, sent } = neighborhood(graph, model, symbols, 1, symbols.get(5))
  assert.equal(context.focusSymbol, 5)
  assert.deepEqual(context.symbols[0].slice(2, 5), ['function', 'getTotal', [6]])
  for (const id of [0, 5, 6]) assert.ok(sent.has(id))
  assert.ok(!sent.has(2))
  assert.doesNotMatch(JSON.stringify(context), /@orders|@storefront|owners|body/)
  const files = Array.from({ length: 180 }, (_, id) => ({
    ...demoCode.files[0],
    path: 'a'.repeat(220) + id + '.ts',
    symbols: [
      {
        ...demoCode.files[0].symbols[0],
        id,
        calls: Array.from({ length: 24 }, (_, i) => (24 * id + i + 1) % 180),
      },
    ],
  }))
  const large = codeModel({ ...demoCode, files })
  const input = neighborhood(graph, large, architectureMap(graph, large).symbols, 0)
  assert.ok(JSON.stringify(input.context).length <= 11400)
  assert.ok(input.sent.size > 10 && input.sent.size < 72)
})

test('successive discoveries keep the commit, reviewed concepts and support new relationships between existing concepts', () => {
  const reviewed = structuredClone(graph)
  reviewed.nodes[0].confirmed = true
  const { symbols } = architectureMap(reviewed, model)
  const input = neighborhood(reviewed, model, symbols, 0)
  const response = JSON.parse(exampleDiscovery(reviewed, 0, input.sent))
  response.nodes[0].confirmed = true
  const first = expand(reviewed, input, JSON.stringify(response))
  assert.equal(first.nodes[8].name, 'Order pricing')
  assert.equal(first.nodes[8].confirmed, false)
  assert.equal(first.nodes[0], reviewed.nodes[0])
  assert.equal(first.commit, reviewed.commit)
  assert.equal(reviewed.nodes.length, 8)
  const deeper = neighborhood(first, model, symbols, 8)
  const next = expand(first, deeper, exampleDiscovery(first, 8, deeper.sent))
  assert.equal(next.nodes[9].name, 'Promotion rules')
  const more = neighborhood(next, model, symbols, 8)
  const connected = expand(
    next,
    more,
    JSON.stringify({ nodes: [], links: [{ from: 8, to: 1, relation: 'totals', confidence: 'medium' }] }),
  )
  assert.equal(connected.nodes.length, 10)
  assert.equal(connected.links.length, next.links.length + 1)
  assert.equal(expand(next, more, '{"nodes":[],"links":[]}'), next)
})

test('discovery rejects disconnected, duplicate, out-of-sample and over-limit proposals atomically', () => {
  const { symbols } = architectureMap(graph, model)
  const input = neighborhood(graph, model, symbols, 0, symbols.get(0))
  assert.equal(input.sent.has(2), false)
  const text = exampleDiscovery(graph, 0, input.sent)
  for (const edit of [
    (data) => (data.nodes[0].evidence = [2]),
    (data) => (data.nodes[0].name = 'payments'),
    (data) => (data.links = []),
    (data) => (data.links[0].from = 4),
    (data) => data.links.push(graph.links[0]),
    (data) => data.links.push({ ...data.links[0], to: 5 }),
    (data) => (data.links[0].to = 9),
    (data) => {
      for (let i = 1; i <= 3; i++) {
        data.nodes.push({ ...data.nodes[0], name: 'Extra ' + i })
        data.links.push({ ...data.links[0], to: 8 + i })
      }
    },
  ]) {
    const data = JSON.parse(text)
    edit(data)
    assert.throws(() => expand(graph, input, JSON.stringify(data)))
  }
  assert.deepEqual(graph, decode(exampleMap()))
})

import { overviewMap } from '../src/domains/workspace/code/architectureMap.ts'
import { matchingConcepts } from '../src/domains/workspace/code/scope.ts'

function largeMap(size) {
  const nodes = Array.from({ length: size }, (_, i) => ({
    ...graph.nodes[0],
    name: 'Workflow ' + i,
    summary: 'A'.repeat(300),
    confirmed: true,
  }))
  const links = Array.from({ length: size - 1 }, (_, i) => ({ ...graph.links[0], from: size - 1, to: i }))
  return { ...graph, nodes, links }
}

test('high-degree zoom keeps the center and newest peers and concept search covers the whole map', () => {
  const large = largeMap(240)
  const map = architectureMap(large, model)
  const first = overviewMap(large, map, [0])
  assert.equal(first.nodes.length, 24)
  assert.ok(!first.nodes.some((n) => n.id === '238'))
  assert.deepEqual(matchingConcepts(large, '238 WORKFLOW'), [238])
  const zoom = conceptDetail(model, map, 239, large.nodes[239].evidence)
  assert.equal(zoom.total, 243)
  assert.ok(zoom.nodes.some((n) => n.id === '239'))
  assert.ok(zoom.nodes.some((n) => n.id === '238'))
  assert.equal(zoom.nodes.length, 27)
  const visible = new Set(zoom.nodes.map((n) => n.id))
  assert.ok(zoom.links.every((l) => visible.has(l.from) && visible.has(l.to)))
  const context = answerContext(large, model, 239, 'Explain Workflow 238')
  assert.equal(context.partial, true)
  assert.ok(JSON.stringify(context).length <= 11400)
  const included = new Set(context.nodes.map((n) => n.id))
  assert.ok(included.has(238) && included.has(239))
  assert.ok(context.links.every(([from, , to]) => included.has(from) && included.has(to)))
  assert.throws(() => decodeAnswer('{"answer":"unsupported","nodes":[200]}', large, included))
})

test('incremental exploration can exceed the initial agent response size without sending the full map', () => {
  const large = largeMap(239)
  const { symbols } = architectureMap(large, model)
  const input = neighborhood(large, model, symbols, 238)
  assert.equal(input.context.maxNodes, 1)
  assert.equal(input.context.known.length, 24)
  assert.equal(input.context.known[0][0], 238)
  assert.ok(JSON.stringify(input.context).length <= 11400)
  const proposal = JSON.parse(exampleDiscovery(large, 238, input.sent))
  const next = expand(large, input, JSON.stringify(proposal))
  assert.equal(next.nodes.length, 240)
  assert.equal(next.links.at(-1).to, 239)
  assert.equal(neighborhood(next, model, symbols, 239).context.maxNodes, 0)
  assert.throws(() => decode(JSON.stringify(large)))
  proposal.nodes[0].name = 'Workflow 221'
  assert.throws(() => expand(large, input, JSON.stringify(proposal)))
  assert.throws(() =>
    expand(large, input, JSON.stringify({ nodes: [], links: [{ ...graph.links[0], from: 221, to: 238 }] })),
  )
})

test('confirmed concepts beyond the rebuild prompt retain validated evidence', () => {
  const large = largeMap(100)
  const files = demoCode.files.map((f) => ({ ...f, fingerprint: 'same' }))
  const previous = {
    graph: large,
    anchors: Object.fromEntries(
      model.layers.Symbols.map(({ symbol: s, file: f }) => [
        s.id,
        [f.path, s.name, s.kind, s.line, s.column],
      ]),
    ),
    fingerprints: Object.fromEntries(files.map((f) => [f.path, f.fingerprint])),
  }
  const input = snapshot({ ...demoCode, files }, model, previous)
  assert.equal(input.context.prior.length, 24)
  assert.ok(JSON.stringify(input.context).length <= 11400)
  const next = decodeMap(exampleMap(), input, 'codex', demoCode.commit)
  assert.equal(next.nodes.filter((n) => n.confirmed).length, 100)
  assert.ok(next.nodes.some((n) => n.name === 'Workflow 99'))
})

test('a rebuild remaps untouched branches outside the prompt and drops a changed evidence file', () => {
  const large = largeMap(28)
  large.nodes = large.nodes.map((node, id) => ({ ...node, confirmed: false, evidence: [id === 25 ? 5 : 0] }))
  large.links = [
    { ...graph.links[0], from: 0, to: 26 },
    { ...graph.links[1], from: 26, to: 25 },
    { ...graph.links[0], from: 26, to: 27 },
  ]
  const files = demoCode.files.map((f) => ({ ...f, fingerprint: 'same' }))
  const previous = {
    graph: large,
    anchors: Object.fromEntries(
      model.layers.Symbols.map(({ symbol: s, file: f }) => [
        s.id,
        [f.path, s.name, s.kind, s.line, s.column],
      ]),
    ),
    fingerprints: Object.fromEntries(files.map((f) => [f.path, f.fingerprint])),
  }
  const refreshed = JSON.stringify({ nodes: [graph.nodes[1], large.nodes[0]], links: [] })
  const rebuild = () =>
    decodeMap(refreshed, snapshot({ ...demoCode, files }, model, previous), 'codex', 'new')
  const before = rebuild()
  assert.deepEqual(
    before.links.map((l) => [before.nodes[l.from].name, before.nodes[l.to].name]),
    [
      ['Workflow 0', 'Workflow 26'],
      ['Workflow 26', 'Workflow 25'],
      ['Workflow 26', 'Workflow 27'],
    ],
  )
  files.find((f) => f.symbols.some((s) => s.id === 5)).fingerprint = 'changed'
  const after = rebuild()
  assert.ok(!after.nodes.some((n) => n.name === 'Workflow 25'))
  assert.equal(after.links.length, 2)
  assert.equal(after.nodes[after.links[1].to].name, 'Workflow 27')
})

test('discovery gives the agent only linkable peer IDs and keeps unrelated names for deduplication', () => {
  const { symbols } = architectureMap(graph, model)
  const { context, sent } = neighborhood(graph, model, symbols, 0, symbols.get(0))
  const ids = new Set(context.known.map((row) => row[0]))
  assert.ok(!ids.has(5))
  assert.ok(context.reservedNames.includes('Cancel order'))
  assert.ok(ids.has(0) && ids.has(1))
  assert.ok(
    context.known.every(
      ([id, , , evidence]) =>
        (id === context.focus || evidence.length > 0) && evidence.every((n) => sent.has(n)),
    ),
  )
  assert.ok(context.connections.every(([a, , b]) => ids.has(a) && ids.has(b)))
  const deep = neighborhood(graph, model, symbols, 0, symbols.get(11))
  assert.equal(deep.context.known[0][0], 0)
  assert.equal(deep.context.focusSymbol, 11)
  assert.ok(deep.context.known.every(([id, , , evidence]) => id === 0 || evidence.length > 0))
})

import { focusFlow, mapFlow } from '../src/design-system/mapFlow.ts'

test('focused Sankey keeps directional ports, evidence and reciprocal relationships without duplicating entities', () => {
  const map = architectureMap(graph, model)
  const detail = conceptDetail(model, map, 0, graph.nodes[0].evidence)
  const links = [...detail.links, { from: '2', to: '0', labels: ['returns', 'returned by'] }]
  const focus = focusFlow('0', detail.nodes, links)
  assert.deepEqual(focus.reciprocal.get('2'), ['→ requests a charge', '← returns'])
  assert.deepEqual(focus.stages, ['Incoming', 'Focus', 'Outgoing'])
  for (const width of [340, 850]) {
    const flow = mapFlow(detail.nodes, links, focus, width, 430, 1)
    const center = flow.positions.get('0')
    assert.equal(center.x, 0)
    assert.ok(flow.positions.get('6').x < center.x)
    assert.ok(flow.positions.get('2').x > center.x)
    assert.ok(flow.positions.get(map.symbols.get(0).id).x > center.x)
    assert.equal(flow.positions.size, detail.nodes.length)
    assert.equal(flow.lanes.length, links.length)
    assert.equal(new Set(flow.lanes.map((l) => l.width)).size, 1)
    assert.ok(flow.lanes.every((l) => l.width > 0 && !l.d.includes('NaN')))
    assert.ok([...flow.positions.values()].every((b) => b.label))
  }
})
test('focused Sankey collapses missing directions and leaves an isolated node on the map', () => {
  const nodes = [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ]
  const links = [{ from: 'a', to: 'b' }]
  assert.deepEqual(focusFlow('a', nodes, links).stages, ['Focus', 'Outgoing'])
  assert.deepEqual(focusFlow('b', nodes, links).stages, ['Incoming', 'Focus'])
  assert.equal(focusFlow('a', nodes.slice(0, 1), []), undefined)
})
