import assert from 'node:assert/strict'
import test from 'node:test'
import { codeModel } from '../src/domains/workspace/code/projection.ts'
import { architectureMap, domainMap } from '../src/domains/workspace/code/architectureMap.ts'
import { crossBatches, crossInput, addCrossLinks } from '../src/domains/workspace/code/crossModules.ts'
import { planScan, beginScan, runScan, retryScan } from '../src/domains/workspace/code/repositoryScan.ts'
import { exampleModule, exampleRelationships } from '../src/domains/workspace/code/exampleArchitecture.ts'
import { demoCode } from '../src/domains/workspace/code/sample.ts'

const empty = { agent: 'codex', commit: demoCode.commit, nodes: [], links: [], sampled: 0 }
const model = codeModel(demoCode)
const respond = async (_, c, g) =>
  c.symbols ? exampleModule(g, new Set(c.symbols.map((s) => s[0]))) : exampleRelationships(g)
const signal = () => new AbortController().signal
const noop = () => {}
test('all modules finishes local declarations first and links the resulting models across modules', async () => {
  const scan = beginScan(empty, model)
  const saves = [],
    statuses = []
  const result = await runScan(
    scan,
    empty,
    model,
    signal(),
    respond,
    (g) => saves.push(g),
    (s) => statuses.push(s),
  )
  assert.deepEqual(
    saves.map((g) => [g.nodes.length, g.links.length]),
    [
      [1, 0],
      [2, 0],
      [2, 1],
    ],
  )
  assert.equal(scan.plan.modules, 2)
  assert.equal(scan.plan.empty, 4)
  assert.equal(scan.cross, 1)
  assert.deepEqual(result.links, [{ from: 1, to: 0, field: 'payment', relation: 'has', confidence: 'high' }])
  assert.match(statuses.at(-1), /Across modules/)
  const map = architectureMap(result, model)
  assert.equal(domainMap(map, 1, map.crossIds, true).links.length, 1)
  assert.deepEqual([...map.modules.values()], ['Payments', 'Storage'])
  assert.equal(crossBatches(result, model).length, 0)
  const again = beginScan(result, model)
  assert.equal(
    await runScan(again, result, model, signal(), respond, () => assert.fail('redundant save'), noop),
    result,
  )
})
test('cancellation or a failed save preserves completed pages and allows resuming the interrupted one', async () => {
  const scan = beginScan(empty, model)
  let saved = empty
  const stop = new AbortController()
  await assert.rejects(
    runScan(
      scan,
      empty,
      model,
      stop.signal,
      async (...args) => {
        if (scan.page === 1) stop.abort()
        return respond(...args)
      },
      (g) => (saved = g),
      noop,
    ),
    { name: 'AbortError' },
  )
  assert.equal(scan.page, 1)
  assert.equal(saved.nodes.length, 1)
  await assert.rejects(
    runScan(
      scan,
      saved,
      model,
      signal(),
      respond,
      async () => {
        throw Error('conflict')
      },
      noop,
    ),
    /conflict/,
  )
  assert.equal(scan.page, 1)
  const result = await runScan(scan, saved, model, signal(), respond, noop, noop)
  assert.equal(result.links.length, 1)
})
test('bad batches are reported without saving invalid evidence or suppressing later modules', async () => {
  const scan = beginScan(empty, model)
  const result = await runScan(
    scan,
    empty,
    model,
    signal(),
    async (...args) => (scan.page === 0 ? 'bad reply' : respond(...args)),
    noop,
    noop,
  )
  assert.equal(scan.rejected.length, 1)
  assert.deepEqual(
    result.nodes.map((n) => n.name),
    ['Order'],
  )
})
function catalog(count) {
  const files = Array.from({ length: count }, (_, id) => ({
    path: 'src/domains/module' + Math.floor(id / 2) + '/file' + id + '.ts',
    owners: ['private-owner'],
    imports: [],
    symbols: [
      {
        id,
        name: 'Account' + id,
        kind: 'interface',
        line: 1,
        column: 1,
        calls: [],
        test: false,
        fields: [{ name: 'peerId', optional: true, owner: id, line: 2, value: 'private-value' }],
      },
    ],
  }))
  const graph = {
    ...empty,
    nodes: files.map((f, id) => ({
      name: 'Business model ' + id,
      kind: 'Domain model',
      evidence: [id],
      summary: 'private-summary',
      confirmed: false,
    })),
  }
  return { graph, m: codeModel({ ...demoCode, files }) }
}
test('directed pairs span multiple target and source batches with bounded metadata', () => {
  const { graph, m } = catalog(159)
  const covered = new Set()
  const batches = crossBatches(graph, m)
  assert.ok(batches.length > 1)
  for (const b of batches) {
    const input = crossInput(graph, b)
    assert.ok(JSON.stringify(input).length <= 11400)
    assert.doesNotMatch(JSON.stringify(input), /private-|owners/)
    for (const source of input.sources)
      for (const [id, mod] of input.targets) {
        if (source.module !== mod) covered.add(source.id + '-' + id)
      }
  }
  for (let i = 0; i < 159; i++)
    for (let j = 0; j < 159; j++)
      if (Math.floor(i / 2) !== Math.floor(j / 2)) assert.ok(covered.has(i + '-' + j))
})
test('only sampled fields and endpoints across modules are accepted', () => {
  const { graph, m } = catalog(4)
  const context = crossInput(graph, crossBatches(graph, m)[0])
  const link = { from: 0, to: 2, relation: 'may refer to', field: 'peerId', confidence: 'medium' }
  const add = (change = {}, c = context) =>
    addCrossLinks(graph, c, JSON.stringify({ links: [{ ...link, ...change }] }))
  assert.deepEqual(add().links, [link])
  assert.throws(() => add({ to: 1 }))
  assert.throws(() => add({ field: 'secret' }))
  assert.throws(() => add({}, { ...context, sources: [] }))
  assert.throws(() => add({}, { ...context, targets: [] }))
  assert.throws(() => add({}, { ...context, maxLinks: 0 }))
  const mapped = architectureMap(
    { ...graph, links: [link, { ...link, from: 1, to: 3 }, { ...link, from: 0, to: 1 }] },
    m,
  )
  assert.equal(domainMap(mapped, undefined, mapped.crossIds, true).links.length, 2)
  assert.equal(domainMap(mapped, 0, mapped.crossIds, true).nodes.length, 2)
})
test('automatic plan covers every eligible declaration, including later samples', () => {
  const { m } = catalog(111)
  const f = Array.from(m.layers.Symbols, (s) => s.symbol)
  const large = codeModel({
    ...demoCode,
    files: [{ path: 'src/domain.ts', symbols: f, imports: [], owners: [] }],
  })
  assert.deepEqual(
    planScan(empty, large).pages.map((p) => p.offset),
    [0, 48, 96],
  )
})

test('retry processes failed samples and only compares newly introduced models', async () => {
  const scan = beginScan(empty, model)
  const first = await runScan(
    scan,
    empty,
    model,
    signal(),
    async (...args) => (scan.page === 0 ? 'bad reply' : respond(...args)),
    noop,
    noop,
  )
  const retry = retryScan(first, model, scan)
  assert.deepEqual(
    retry.plan.pages.map((p) => p.name),
    ['Payments'],
  )
  const saved = await runScan(retry, first, model, signal(), respond, noop, noop)
  assert.equal(saved.links.length, 1)
  assert.equal(saved.nodes[saved.links[0].from].name, 'Order')
  const { m, graph } = catalog(6)
  const extra = crossBatches(graph, m, 4)
  for (const input of extra) {
    for (const source of input.sources) for (const [id] of input.targets) assert.ok(source.id >= 4 || id >= 4)
  }
  assert.equal(crossBatches(graph, m, graph.nodes.length).length, 0)
})
test('rejected cross-module responses can be retried without reanalyzing module pages', async () => {
  const first = beginScan(empty, model)
  const base = await runScan(
    first,
    empty,
    model,
    signal(),
    async (...args) => (args[1].targets ? '{"links":[{"from":666}]}' : respond(...args)),
    noop,
    noop,
  )
  assert.equal(first.rejectedBatches.length, 1)
  const retry = retryScan(base, model, first)
  assert.equal(retry.plan.pages.length, 0)
  const result = await runScan(retry, base, model, signal(), respond, noop, noop)
  assert.equal(result.links.length, 1)
  assert.equal(retry.rejected.length, 0)
})
