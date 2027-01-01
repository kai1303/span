import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fleetTopology, serviceScope } from '../src/domains/operations/infrastructure.ts'
import { investigate } from '../src/domains/operations/investigate.ts'
import { recoveryReview, trackIncidents } from '../src/domains/operations/incidentRecovery.ts'
import { incidentTrace } from '../src/domains/workspace/incidentTrace.ts'
import {
  incidentGraphLink,
  infrastructureLink,
  infrastructureScope,
} from '../src/domains/operations/infrastructureScope.ts'
import { infrastructureGraph } from '../src/domains/workspace/infrastructureGraph.ts'
import { knowledgeMap } from '../src/domains/workspace/knowledgeMap.ts'
import { readRoute, sidebarLinks } from '../src/shell/navigation.ts'
import { contributorRoute } from '../src/shell/contributorNavigation.ts'

const now = 1800000000000
const scope = (context, environment) => ({
  context,
  environment,
  namespace: 'shop',
  at: now,
  status: 'ready',
  missing: [],
  services: ['api', 'ledger'].map((name) => ({ name, id: context + '-' + name })),
  observations: [
    { kind: 'workload', source: 'Kubernetes', name: 'ledger', service: context + '-ledger', text: 'Ready' },
    { kind: 'dependsOn', source: 'Tempo', service: context + '-api', to: context + '-ledger' },
    { kind: 'dependsOn', source: 'Tempo', service: context + '-api', to: 'other-ledger' },
  ],
})
const east = scope('east', 'Production')
const west = scope('west', 'Staging')
const items = [east, west, scope('other', 'Production')].flatMap((s) =>
  s.services.map((row) => ({
    kind: 'service',
    title: row.name,
    id: row.id,
    service: { teamName: 'Platform' },
  })),
)
const feed = {
  synced: now / 1000,
  rows: ['', ' · cluster=west', ' · cluster=absent'].map((tag, i) => ({
    title: 'Timeout ' + i,
    detail: 'active · service=ledger · namespace=shop' + tag,
  })),
}
const aggregate = (scopes) => fleetTopology(items, { status: 'ready', enabled: true, scopes }, feed, now)

test('Infrastructure has an EM-only extension route and preserves scope queries', () => {
  assert.equal(sidebarLinks('Extensions')[0].path, 'infrastructure')
  const hash = '#/infrastructure?view=resources&environment=Staging'
  assert.equal(readRoute(hash).page.extensionQuery, hash.split('?')[1])
  assert.equal(contributorRoute(hash).page.key, 'home')
})

test('a single filtered scope carries its own status, identity, coverage and collection time', () => {
  const staging = { ...west, at: now - 5000, sources: [{ name: 'Tempo' }] }
  const { filtered } = infrastructureScope(aggregate([east, staging]), 'environment=Staging')
  assert.equal(filtered.environment, 'Staging')
  assert.equal(filtered.context, 'west')
  assert.equal(filtered.namespace, 'shop')
  assert.equal(filtered.at, staging.at)
  assert.ok(filtered.coverage.has('Tempo'))
  const unavailable = infrastructureScope(
    aggregate([east, { ...west, status: 'unavailable' }]),
    'environment=Staging',
  ).filtered
  assert.equal(unavailable.status, 'unavailable')
  assert.equal(unavailable.at, undefined)
})

test('failed and stale inventories retain scoped catalog IDs without reviving telemetry', () => {
  const down = {
    context: 'west',
    namespace: 'shop',
    environment: 'Staging',
    status: 'unavailable',
    lastKnownServiceIds: ['west-api', 'deleted'],
  }
  for (const peer of [down, { ...west, at: now - 180000 }]) {
    const { filtered } = infrastructureScope(aggregate([east, peer]), 'environment=Staging')
    assert.deepEqual(filtered.lastKnownServiceIds, peer === down ? ['west-api'] : ['west-api', 'west-ledger'])
    assert.deepEqual(filtered.observations, [])
    assert.deepEqual(filtered.services, [])
    assert.equal(knowledgeMap(items, [], filtered, 'infrastructure').infrastructure.size, 0)
  }
  assert.equal(
    infrastructureScope(aggregate([east, down]), 'environment=Production').filtered.lastKnownServiceIds,
    undefined,
  )
})

test('missing scope keys survive tab links until explicitly cleared', () => {
  const live = aggregate([east, west])
  const key = JSON.stringify(['retired & missing', 'shop'])
  for (const view of ['Resources', 'Topology', 'Overview']) {
    const route = readRoute(infrastructureLink(view, key, 'Staging')).page
    const selection = infrastructureScope(live, route.extensionQuery ?? route.topologyQuery)
    assert.equal(selection.key, key)
    assert.equal(selection.scopes.length, 0)
  }
  const cleared = readRoute(infrastructureLink('Overview', null, 'Staging')).page
  assert.equal(infrastructureScope(live, cleared.extensionQuery).scopes[0].context, 'west')
})

test('an active Grafana alert becoming ambiguous blocks recovery only for matching services', () => {
  const incidents = east.services.map(({ id }) => ({
    id: 'incident-' + id,
    title: id,
    kind: 'incident',
    incident: { serviceId: id, environment: 'Production', at: now - 10000, severity: 'SEV2' },
  }))
  const records = [...items, ...incidents]
  let previous = []
  function collect(pass, rows) {
    const at = now + pass * 60000
    const primary = {
      ...east,
      at,
      observations: east.services.map(({ id }) => ({
        service: id,
        kind: 'trace',
        source: 'Tempo',
        healthy: true,
        sampleAt: at - 1000,
      })),
    }
    const scopes = pass ? [primary, { ...west, status: 'unavailable' }] : [primary]
    const live = fleetTopology(
      records,
      { enabled: true, status: 'ready', scopes },
      { synced: at / 1000, rows },
      at,
    )
    live.recovery = previous = trackIncidents(records, live, at, previous)
    return incidents.map((item) => {
      const scope = serviceScope(live, item.incident.serviceId)
      return recoveryReview(item, investigate(records, item, scope, at), scope, at)
    })
  }
  const active = [feed.rows[0]]
  assert.equal(collect(0, active)[1].services[0].status, 'Failing')
  collect(1, active)
  const [api, ledger] = collect(2, active)
  assert.equal(api.ready, true)
  assert.equal(ledger.ready, false)
  assert.equal(ledger.services[0].status, 'Incomplete')
  assert.equal(collect(3, [feed.rows[1]])[1].ready, false)
  assert.equal(collect(4, [feed.rows[1]])[1].ready, true)
})
test('shared graph keeps matching namespace and workload names distinct across clusters', () => {
  const live = aggregate([east, west])
  const workspace = knowledgeMap(items, [], live)
  const all = knowledgeMap(items, [], live, 'infrastructure')
  assert.equal(workspace.all.filter((e) => e.type === 'cluster').length, 1)
  assert.equal(all.all.filter((e) => e.type === 'cluster').length, 2)
  assert.equal(all.all.filter((e) => e.type === 'workload').length, 2)
  assert.equal(all.links.filter((l) => l.predicate === 'hostsNamespace').length, 2)
  assert.equal(all.links.filter((l) => l.relation === 'dependsOn').length, 2)
  assert.equal(workspace.links.filter((l) => l.relation === 'dependsOn').length, 1)
  assert.ok([...workspace.infrastructure.keys()].every((k) => all.infrastructure.has(k)))
  for (const workload of all.all.filter((e) => e.type === 'workload')) {
    const resource = all.infrastructure.get(workload.id)
    assert.equal(resource.namespace, 'shop')
    assert.equal(resource.environment, resource.cluster === 'east' ? 'Production' : 'Staging')
    assert.equal(resource.observation.service, resource.cluster + '-ledger')
  }

  const graph = infrastructureGraph(all, live, false)
  assert.ok(graph.ids.has('east-api') && graph.ids.has('west-api'))
  assert.ok(!graph.ids.has('other-api'))
  assert.equal(graph.signals.get('west-ledger').text, 'Timeout 1')
  assert.equal(graph.signals.get('east-ledger').text, 'Ready')
})
test('Topology stays inside Infrastructure, preserves environment and never widens a missing scope', () => {
  const live = aggregate([east, west])
  const route = readRoute(infrastructureLink('Topology', west, 'Staging')).page
  assert.equal(route.key, 'infrastructure')
  assert.equal(new URLSearchParams(route.extensionQuery).get('view'), 'topology')
  assert.equal(route.extensionQuery, route.topologyQuery)
  assert.equal(readRoute('#/infrastructure?view=topology&environment=Staging').page.key, 'infrastructure')
  assert.equal(readRoute('#/knowledge?domain=Infrastructure&environment=Staging').page.key, 'knowledge')
  const scope = infrastructureScope(live, route.topologyQuery)
  assert.equal(scope.scopes.length, 1)
  assert.equal(scope.selected.context, 'west')
  const model = knowledgeMap(items, [], scope.filtered, 'infrastructure')
  const graph = infrastructureGraph(model, scope.filtered, true)
  assert.ok(graph.ids.has('west-ledger') && !graph.ids.has('east-ledger'))
  assert.equal(infrastructureScope(aggregate([east]), route.topologyQuery).scopes.length, 0)
})
test('alerts and investigation stay with the right cluster when namespaces overlap', () => {
  const live = aggregate([east, west])
  assert.equal(live.observations.filter((r) => r.source === 'Grafana').length, 0)
  const alerts = serviceScope(live, 'west-api').observations.filter((r) => r.source === 'Grafana')
  assert.deepEqual(
    alerts.map((r) => r.text),
    ['Timeout 1'],
  )
  const report = investigate(
    items,
    items.find((item) => item.id === 'west-api'),
    live,
    now,
  )
  assert.equal(report.environment, 'Staging')
  assert.equal(report.suspect.id, 'west-ledger')
  assert.deepEqual(
    report.blast.map((b) => b.id),
    ['west-api'],
  )
  for (const peer of [
    { ...west, status: 'unavailable' },
    { ...west, status: 'disabled' },
    { ...west, at: now - 200000 },
  ]) {
    const partial = aggregate([east, peer])
    assert.equal(partial.scopes[1].observations.length, 0)
    assert.deepEqual(
      partial.observations.map((o) => o.kind),
      ['workload', 'dependsOn'],
    )
  }
})

test('incident links preserve the topology selection and trace only its live evidence', () => {
  const id = 'outage & spike'
  const incident = { serviceId: 'west-api', environment: 'Staging', severity: 'SEV2', at: now - 1000 }
  const records = [
    ...items,
    { id, kind: 'incident', title: 'West outage', incident },
    { id: 'old', kind: 'incident', title: 'Resolved', incident: { ...incident, resolvedAt: now } },
    {
      id: 'prod',
      kind: 'incident',
      title: 'Other environment',
      incident: { ...incident, environment: 'Production' },
    },
  ]
  const knowledge = readRoute(incidentGraphLink(id, west, 'Staging')).page
  assert.equal(knowledge.key, 'knowledge')
  assert.equal(knowledge.incidentTraceId, id)
  const route = readRoute(incidentGraphLink(id, west, 'Staging', true)).page
  assert.equal(route.key, 'infrastructure')
  assert.equal(route.incidentTraceId, id)
  assert.equal(new URLSearchParams(route.extensionQuery).get('incident'), id)
  assert.equal(route.topologyQuery, infrastructureLink('Topology', west, 'Staging').split('?')[1])
  const live = aggregate([east, west])
  const { filtered } = infrastructureScope(live, route.topologyQuery)
  const model = knowledgeMap(records, [], filtered, 'infrastructure')
  const graph = infrastructureGraph(model, filtered, true, false, now)
  assert.ok(graph.ids.has(id))
  assert.ok(!graph.ids.has('old') && !graph.ids.has('prod'))
  const trace = incidentTrace(model, records, filtered, id, now)
  assert.equal(trace.suspect.id, 'west-ledger')
  assert.equal(trace.descriptions.get('west-api'), 'Affected service')
  assert.equal(trace.descriptions.get('west-ledger'), 'Suspected root cause')
  assert.ok(!trace.ids.has('east-ledger'))
  const absent = infrastructureScope(
    live,
    infrastructureLink('Topology', east, 'Staging').split('?')[1],
  ).filtered
  assert.equal(absent.observations.length, 0)
  assert.equal(
    incidentTrace(knowledgeMap(records, [], absent, 'infrastructure'), records, absent, id, now).lead,
    false,
  )
})
