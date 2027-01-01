import test from 'node:test'
import assert from 'node:assert/strict'
import { knowledgeMap, mapWindow, visibleGraph } from '../src/domains/workspace/knowledgeMap.ts'
import { releaseMatcher } from '../src/domains/insights/releaseLink.ts'
import { knowledgeIndex } from '../src/domains/workspace/knowledgeIndex.ts'
import { baselineWindow } from './knowledge-window-baseline.mjs'
import { scaleData } from './knowledge-scale-data.mjs'

test('large ring keeps connected examples of each domain without leaking filtered neighbors', () => {
  const { data, claims, development } = scaleData(250)
  const graph = knowledgeMap(data.items, claims, undefined, 'workspace', development)
  const groups = (nodes) => new Set(nodes.map((n) => n.group))
  const { nodes, links } = mapWindow(graph, graph.all)
  assert.equal(nodes.length, 180)
  assert.deepEqual(groups(nodes), groups(graph.all))
  assert.equal(new Set(links.flatMap((l) => [l.from, l.to])).size, nodes.length)
  const matches = graph.all.filter((n) => n.type === 'pull request')
  const filtered = mapWindow(graph, matches)
  assert.equal(filtered.nodes.length, 180)
  assert.ok(filtered.nodes.every((n) => n.type === 'pull request'))
  assert.equal(filtered.links.length, 0)
})

test('release index separates repositories and preserves SHA ambiguity until a longer prefix is supplied', () => {
  const a = { repo: 'acme/app', number: 12, merged: 10, sha: 'abcdef12'.padEnd(40, '0') }
  const b = { ...a, sha: 'abcdef13'.padEnd(40, '0'), number: 13, merged: 20 }
  const match = releaseMatcher([a, b, { ...a, repo: 'acme/other' }, { ...a, merged: null }])
  const find = (revision) => match({ revision, at: 15000 }, 'Acme/App')
  for (const revision of ['#12', 'Acme/App#12', 'ABCDEF12', a.sha]) assert.equal(find(revision).pull, a)
  assert.match(find('abcdef1').gap, /Multiple/)
  assert.match(find('abcdef13').gap, /after deployment/)
  for (const revision of ['abcdef', 'acme/other#12', '12']) assert.equal(find(revision).pull, undefined)
})

function compareWindow(graph, ...args) {
  const expected = baselineWindow(graph, ...args)
  const actual = mapWindow(graph, ...args)
  assert.deepEqual(
    actual.nodes.map((n) => n.id),
    expected.nodes.map((n) => n.id),
  )
  assert.equal(actual.links.length, expected.links.length)
  actual.links.forEach((link, i) => assert.equal(link, expected.links[i]))
  return actual
}

test('window parity preserves degree ties, priority, expansion and directed parallel links', () => {
  const all = Array.from({ length: 231 }, (_, i) => ({
    id: String(i),
    group: i === 229 ? 'People' : i % 3 ? 'Delivery' : 'Strategy',
  }))
  const entries = new Map(all.map((n) => [n.id, n]))
  const neighbors = new Map(all.map((n) => [n.id, []]))
  const links = []
  function add(from, to) {
    links.push({ from, to })
    neighbors.get(from).push({ id: to })
    neighbors.get(to).push({ id: from })
  }
  for (const { id } of all.slice(1, -1)) add('0', id)
  for (let i = 1; i < 90; i++) {
    for (let j = 1; j < 90; j += 2) add(String(j), String(i))
  }
  add('1', '3')
  const graph = { all, entries, neighbors, links }
  const filtered = all.slice(10).reverse()
  for (const matches of [[], [all[230]], all.slice(0, 180), filtered, all]) {
    for (const selected of [undefined, 'missing', '0', '1', '230']) {
      compareWindow(graph, matches, selected)
      compareWindow(graph, matches, selected, ['missing', '230', '229', '229'], 17)
    }
  }
  const incident = all.slice(0, 205).map((n) => n.id)
  assert.equal(compareWindow(graph, all, undefined, incident, incident.length).nodes.length, 205)
})

test('changing selections reuses both full and filtered rankings without rescanning inputs', () => {
  const { data, claims, development } = scaleData(250)
  const model = visibleGraph(knowledgeMap(data.items, claims, undefined, 'workspace', development))
  const reads = { all: 0, links: 0, filtered: 0 }
  const track = (name, items) =>
    new Proxy(items, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads[name]++
        return Reflect.get(target, key, receiver)
      },
    })
  const graph = { ...model, all: track('all', model.all), links: track('links', model.links) }
  const filtered = track(
    'filtered',
    model.all.filter((e) => e.group === 'Delivery'),
  )
  assert.ok(filtered.length > 180)
  for (const matches of [graph.all, filtered]) mapWindow(graph, matches)
  for (const [i, matches] of [graph.all, filtered, graph.all, filtered].entries()) {
    const selected = 'task-' + (i + 1)
    const expected = baselineWindow(graph, matches, selected)
    reads.all = reads.links = reads.filtered = 0
    const result = mapWindow(graph, matches, selected)
    assert.equal(reads.all, expected.nodes.length)
    assert.equal(reads.filtered, 0)
    assert.ok(reads.links < graph.links.length)
    assert.deepEqual(result, expected)
  }
})

test('immutable metadata, relationship and visibility updates invalidate the projected window', () => {
  const { data, claims, development } = scaleData(250)
  const project = knowledgeIndex()
  const build = (items) => visibleGraph(project(items, claims, undefined, 'workspace', development))
  const before = build(data.items)
  compareWindow(before, before.all, 'task-1')
  const changed = data.items.map((row) =>
    row.id === 'task-1' ? { ...row, title: 'Renamed', owner: 'owner-ledger' } : row,
  )
  const after = build(changed)
  const { nodes, links } = compareWindow(after, after.all, 'task-1')
  assert.equal(nodes.find((n) => n.id === 'task-1').label, 'Renamed')
  assert.ok(links.some((l) => l.from === 'task-1' && l.to === 'owner-ledger'))
  assert.ok(!links.some((l) => l.from === 'task-1' && l.to === 'owner-payments'))
  const removed = build(changed.filter((row) => row.id !== 'task-1'))
  assert.ok(!compareWindow(removed, removed.all, 'task-1').nodes.some((n) => n.id === 'task-1'))
})
