import test from 'node:test'
import assert from 'node:assert/strict'
import { knowledgeIndex } from '../src/domains/workspace/knowledgeIndex.ts'
import { knowledgeMap, mapWindow } from '../src/domains/workspace/knowledgeMap.ts'
import { scaleData } from './knowledge-scale-data.mjs'
import { evidence } from '../src/shell/agentEvidence.ts'
import { readRoute } from '../src/shell/navigation.ts'

function check(index, ...args) {
  const actual = index(...args)
  const full = knowledgeMap(...args)
  for (const key of [
    'entries',
    'all',
    'neighbors',
    'links',
    'searchIndex',
    'claims',
    'infrastructure',
    'recoveryEnvironments',
  ])
    assert.deepEqual(actual[key], full[key], key)
  for (const n of full.all) assert.deepEqual(actual.edges(n.id), full.edges(n.id), n.id)
  assert.deepEqual(mapWindow(actual, actual.all), mapWindow(full, full.all))
  return actual
}

test('row edits patch graph snapshots and search while preserving old graph and unaffected connections', () => {
  const { data, development, claims } = scaleData(65)
  const index = knowledgeIndex()
  let rows = data.items
  const run = () => check(index, rows, claims, undefined, 'workspace', development)
  const first = run()
  assert.equal(run(), first)
  assert.equal(
    index(structuredClone(rows), structuredClone(claims), undefined, 'workspace', {
      ...development,
      now: development.now + 1,
    }),
    first,
  )
  const edit = (id, changes) => {
    rows = rows.map((r) => (r.id === id ? { ...r, ...changes } : r))
    return run()
  }
  const renamed = edit('project-payments', { title: 'Customer transfers' })
  assert.equal(renamed.links, first.links)
  assert.ok(renamed.searchIndex.get('task-1').includes('customer transfers'))
  assert.ok(!first.searchIndex.get('task-1').includes('customer transfers'))
  const moved = edit('task-1', {
    projectId: 'project-ledger',
    owner: 'owner-identity',
    people: ['owner-checkout'],
  })
  assert.equal(moved.entries.get('task-2'), first.entries.get('task-2'))
  assert.equal(moved.neighbors.get('task-2'), first.neighbors.get('task-2'))
  assert.equal(moved.links.at(-1), first.links.at(-1))
  assert.ok(first.edges('task-1').some((e) => e.to === 'owner-payments'))
  edit('task-1', { title: 'Change retry', owner: undefined })
  const added = { ...rows.find((r) => r.id === 'task-1'), id: 'new', labels: [], sourceId: 'task-1' }
  rows = [added, ...rows]
  const inserted = run()
  assert.equal(inserted.links.at(-1), first.links.at(-1))
  rows = rows.filter((r) => r.id !== 'owner-identity' && r.id !== 'new')
  run()
  rows = rows.toReversed()
  run()
})

test('private ancestors, approved sources, topology, releases and time gates invalidate stale facts', () => {
  const { data, development, claims } = scaleData(10)
  const index = knowledgeIndex()
  const run = (rows = data.items, raw = claims, dev = development, live) =>
    check(index, rows, raw, live, 'workspace', dev)
  const first = run()
  const live = {
    status: 'ready',
    context: 'local',
    namespace: 'synthetic',
    environment: 'Production',
    services: [],
    observations: [{ kind: 'workload', service: 'service-ledger', name: 'ledger-web' }],
  }
  run(data.items, claims, development, live)
  run()
  const hidden = data.items.map((r) => (r.id === 'task-1' ? { ...r, sourceId: 'owner-ledger' } : r))
  assert.ok(!run(hidden).entries.has('task-1'))
  const withdrawn = run(data.items, claims.slice(1))
  assert.ok(!withdrawn.entries.has('evidence:implements-1'))
  run(
    data.items,
    claims.map((c) => ({ ...c, conflict: true })),
  )
  run(data.items.filter((r) => r.id !== 'notes'))
  run(data.items, claims, { ...development, pulls: development.pulls.slice(1) })
  run(data.items, claims, { ...development, now: development.now - 5400000 })
  run(
    data.items.map((r) =>
      r.id === 'deploy-1' ? { ...r, deployment: { ...r.deployment, outcome: 'Rolled back' } } : r,
    ),
  )
  run(data.items.map((r) => (r.id === 'task-1' ? { ...r, labels: [] } : r)))
  assert.deepEqual(run().links, first.links)
})

test('agent snapshot follows fresh evidence, source failures and edits to the selected record', () => {
  const {
    today,
    data: { items },
    claims,
    development,
  } = scaleData(10)
  const projectKnowledge = knowledgeIndex()
  const source = { page: readRoute('#/knowledge').page, today, items, claims, development }
  for (const patch of [
    {},
    { claims: structuredClone(claims) },
    { claims: [] },
    { development: undefined },
    { items: items.filter((r) => r.id !== 'deploy-1') },
    { item: { ...items.find((r) => r.id === 'task-1'), title: 'Unsaved title' } },
    {},
  ]) {
    const question = 'Did REQ-00001 ship to production?'
    const actual = evidence({ ...source, ...patch, projectKnowledge }, question)
    assert.deepEqual(actual, evidence({ ...source, ...patch }, question))
  }
})

test('missing and withdrawn change IDs never use the production environment as a substitute', () => {
  const {
    today,
    data: { items },
    development,
    claims,
  } = scaleData(10)
  const source = {
    today,
    items,
    development,
    claims,
    projectKnowledge: knowledgeIndex(),
    page: readRoute('#/knowledge').page,
  }
  assert.ok(evidence(source, 'Did REQ-00001 ship to Production?').graphTrace.path.length)
  claims[0].approved = false
  for (const ref of ['REQ-00001', 'REQ-00099', 'span-fixture/payments#9999']) {
    const result = evidence(source, 'Did ' + ref + ' ship to Production?')
    assert.equal(result.graphTrace.unavailable, true)
    assert.deepEqual(result.knowledge, [])
    assert.deepEqual(result.records, [])
  }
})
