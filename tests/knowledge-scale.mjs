import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { knowledgeMap, mapWindow, visibleGraph } from '../src/domains/workspace/knowledgeMap.ts'
import { evidence } from '../src/shell/agentEvidence.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { knowledgeIndex } from '../src/domains/workspace/knowledgeIndex.ts'
import { baselineWindow } from './knowledge-window-baseline.mjs'
import { scaleData } from './knowledge-scale-data.mjs'

const page = readRoute('#/knowledge').page
function measure(samples, callback) {
  const start = performance.now()
  const result = callback()
  samples.push(performance.now() - start)
  return result
}
function stats(samples) {
  const sorted = samples.slice(2).sort((a, b) => a - b)
  return [0.5, 0.95].map((p) => sorted[Math.ceil(p * sorted.length) - 1].toFixed(1)).join('/')
}

// Alternate the overview and a stable filter, with a different task on every hop.
// The first two calls warm the two rankings. Compare identity and order outside the timer.
function compareWindows(graph, count) {
  const filtered = graph.all.filter((n) => n.group === 'Delivery')
  const baseline = []
  const indexed = []
  for (let i = 0; i < 22; i++) {
    const matches = i % 2 ? filtered : graph.all
    const selected = 'task-' + (1 + Math.floor((i * count) / 22))
    const before = measure(baseline, () => baselineWindow(graph, matches, selected))
    const after = measure(indexed, () => mapWindow(graph, matches, selected))
    for (const key of ['nodes', 'links']) {
      assert.equal(after[key].length, before[key].length)
      after[key].forEach((item, j) => assert.equal(item, before[key][j]))
    }
  }
  return { visibleNodes: graph.all.length, baselineMs: stats(baseline), indexedMs: stats(indexed) }
}

const windowsOnly = process.argv.includes('--windows')
for (const count of windowsOnly ? [10000] : [10, 50, 250, 1000, 2000, 5000, 10000]) {
  const fixture = scaleData(count)
  if (process.env.DUMP_DIR)
    await writeFile(process.env.DUMP_DIR + '/changes-' + count + '.json', JSON.stringify(fixture))
  const {
    today,
    data: { items },
    claims,
    development,
    cases,
  } = fixture
  if (windowsOnly) {
    const graph = visibleGraph(knowledgeMap(items, claims, undefined, 'workspace', development))
    console.log({ count, ...compareWindows(graph, count) })
    continue
  }
  const source = { page, items, claims, development, today, projectKnowledge: knowledgeIndex() }
  const update = knowledgeIndex()
  const row = items.findIndex((r) => r.id === 'task-1')
  let rows = items
  const metadata = [],
    relationships = [],
    repeat = []
  const build = [],
    ring = [],
    query = []
  let graph, overview
  for (let j = 0; j < 22; j++) {
    graph = measure(build, () => {
      const m = knowledgeMap(items, claims, undefined, 'workspace', development)
      void m.searchIndex
      return m
    })
    assert.equal(graph.claims.length, claims.length)
    overview = measure(ring, () => mapWindow(graph, graph.all))
    if (j === 0) void update(items, claims, undefined, 'workspace', development).searchIndex
    const status = j % 2 ? 'Completed' : 'In Progress'
    const owner = j % 2 ? 'owner-ledger' : 'owner-payments'
    const edit = (fields, timings) => {
      rows = rows.with(row, { ...rows[row], ...fields })
      const result = measure(timings, () => {
        const next = update(rows, claims, undefined, 'workspace', development)
        void next.searchIndex
        return next
      })
      assert.equal(result.entries.get('task-1').row.status, status)
      return result
    }
    const before = edit({ status }, metadata)
    const after = edit({ owner }, relationships)
    assert.equal(before.links.at(-1), after.links.at(-1))
    assert.ok(after.edges('task-1').some((e) => e.relation === 'ownedBy' && e.to === owner))
    assert.equal(
      measure(repeat, () => update(rows, claims, undefined, 'workspace', development)),
      after,
    )
    const test = cases[Math.round(((j % 20) * (cases.length - 1)) / 19)]
    // Agent fetches claims anew at send time.
    const fresh = { ...source, claims: structuredClone(claims) }
    const answer = measure(query, () => evidence(fresh, 'Did ' + test.requirement + ' ship to production?'))
    const { origin, path } = answer.graphTrace
    assert.equal(origin.title, test.requirement)
    assert.deepEqual(
      path.filter((s) => s.relation === 'mergedAs').map((s) => [s.from.title, s.to.title]),
      [[test.ref, test.sha]],
    )
    assert.ok(
      path.some(
        (s) => s.from.title === test.run && s.relation === (test.failed ? 'failedTest' : 'passedTest'),
      ),
    )
    assert.equal(
      path.some((s) => s.relation === 'rollsOut'),
      !test.failed,
    )
    assert.deepEqual(
      answer.records.filter((r) => r.environment).map((r) => r.environment),
      test.failed ? [] : [test.environment],
    )
    assert.ok(
      answer.knowledge.some(
        (c) =>
          c.quote === test.ref + ' implements ' + test.requirement + '.' &&
          c.steps.some((step) => path[step - 1].relation === 'implements'),
      ),
    )
  }
  const connected = new Set(overview.links.flatMap((l) => [l.from, l.to]))
  const domains = (nodes) => new Set(nodes.map((n) => n.group)).size
  assert.equal(domains(overview.nodes), domains(graph.all))
  assert.equal(connected.size, overview.nodes.length)
  console.log({
    count,
    nodes: graph.all.length,
    links: graph.links.length,
    visible: overview.nodes.length,
    edges: overview.links.length,
    isolated: overview.nodes.length - connected.size,
    domains: domains(overview.nodes) + '/' + domains(graph.all),
    ...compareWindows(visibleGraph(graph), count),
    buildMs: stats(build),
    ringMs: stats(ring),
    statusMs: stats(metadata),
    ownerMs: stats(relationships),
    unchangedMs: stats(repeat),
    warmAgentMs: stats(query),
  })
}
