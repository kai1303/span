import test from 'node:test'
import assert from 'node:assert/strict'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { sampleDevelopment } from '../src/domains/workspace/sampleFlow.ts'
import { sampleFleet } from '../src/domains/operations/sampleFleet.ts'
import { paymentDrill } from '../src/domains/operations/sampleInfrastructure.ts'
import { infrastructureScope } from '../src/domains/operations/infrastructureScope.ts'
import { infrastructureGraph } from '../src/domains/workspace/infrastructureGraph.ts'
import { visibleGraph, knowledgeMap, mapWindow } from '../src/domains/workspace/knowledgeMap.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { requestBody } from '../src/shell/agentClient.ts'

const today = '2026-12-28'
const now = new Date(today + 'T09:40').getTime()
const items = [...exampleData(today).items, ...paymentDrill(now)]
const monitoring = sampleFleet(items, now)
const page = readRoute('#/knowledge?domain=Infrastructure&environment=Production').page
const source = { page, role: 'em', today, items, monitoring, development: sampleDevelopment(items, now) }
const trace = (question, patch = {}) =>
  requestBody({ ...source, ...patch }, { attached: true, question, history: [] }, 'codex').context.graphTrace

test('expanded EM production ring fits all 17 resource types without sampling', () => {
  const { filtered } = infrastructureScope(monitoring, page.topologyQuery)
  const model = visibleGraph(knowledgeMap(items, [], filtered, 'infrastructure', source.development))
  const { ids } = infrastructureGraph(model, filtered, true, false, now)
  const ring = mapWindow(
    model,
    model.all.filter((e) => ids.has(e.id)),
  )
  assert.equal(ring.nodes.length, ids.size)
  assert.ok(ring.links.length > 250)
  const counts = {
    microservice: 8,
    queue: 7,
    cache: 8,
    'external dependency': 4,
    'data flow': 5,
    pod: 17,
    node: 6,
    container: 20,
    vpc: 2,
    dns: 4,
    'load balancer': 4,
    slo: 8,
    sla: 8,
    'error budget': 8,
    'on-call rotation': 7,
    'root cause': 6,
    postmortem: 6,
  }
  for (const [type, n] of Object.entries(counts))
    assert.equal(ring.nodes.filter((e) => e.type === type).length, n, type)
  assert.ok(ring.nodes.every((e) => ring.links.some((link) => link.from === e.id || link.to === e.id)))
})

test('retrieval separates operational roles, direct resources and transitive dependencies', () => {
  for (const [question, relations, answer] of [
    ['Which on-call rotation covers Payment gateway?', ['rotationCoverage'], 'commerce-primary'],
    ['Which cache does Payment gateway use?', ['usesCache'], 'payment-tokens'],
    ['Which node hosts payments-prod-2?', ['scheduledOn'], 'worker-east-4'],
    ['Which containers run in payments-prod-2?', ['containsContainer', 'containsContainer'], 'telemetry'],
    ['Which queue does Payment gateway publish to?', ['publishesTo'], 'payment-captured'],
    ['Which services consume payment-captured?', ['consumesFrom', 'consumesFrom'], 'Notifications'],
    ['What is the error budget for authorization-success?', ['errorBudget'], 'monthly'],
    ['Which SLA covers Payment gateway?', ['serviceAgreement'], 'payments-agreement'],
    ['Which external dependency does Payment gateway require?', ['requiresExternal'], 'card-network'],
    ['What VPC contains ledger-primary?', ['inVpc'], 'vpc-00000abc'],
    [
      'What was the root cause of Authorization timeouts? Which postmortem reviewed it?',
      ['incidentCause', 'reviewsIncident'],
      'provider-pool-exhaustion',
    ],
    [
      'What is the path between payments.edge.example.test and Payment gateway?',
      ['dnsTarget', 'forwardsTraffic', 'routesTo'],
      'payments-api',
    ],
    ['Which services depend on Ledger?', ['dependsOn', 'dependsOn'], 'Checkout API'],
  ]) {
    const result = trace(question)
    assert.deepEqual(result?.path.map((e) => e.relation).sort(), relations.sort(), question)
    assert.ok(JSON.stringify(result.path).includes(answer), question)
  }
  assert.ok(!trace('Which service uses phantom-redis?'))
  assert.ok(!trace('Which node hosts payments-prod-2?', { monitoring: undefined }))
  assert.ok(!trace('Which node hosts payments-prod-2?', { role: 'ic' }))
})

test('a highlighted incident retrieves scoped evidence, the complete runbook and both impact branches', () => {
  const incidentId = 'ops-demo-payment-timeouts'
  const page = readRoute(
    '#/knowledge?domain=Infrastructure&environment=Production&incident=' + incidentId,
  ).page
  const current = {
    role: 'em',
    page,
    observationTime: now,
    example: true,
    monitoring: sampleFleet(items, now, 'cascade'),
    view: {
      page: 'knowledge',
      layout: 'Graph',
      rows: [],
      summary: { incident: 'Payment authorizations timing out' },
    },
  }
  const ask = (patch = {}) =>
    trace('Investigate this incident, its root cause, blast radius and recovery.', { ...current, ...patch })
  const result = ask()
  const { incident } = result
  assert.equal(result.origin.title, incident.title)
  assert.equal(result.example, true)
  assert.equal(incident.partial, false)
  assert.equal(incident.cause.status, 'Suspected only')
  assert.equal(incident.cause.resource, 'RDS · ledger-primary')
  assert.deepEqual(
    incident.cause.signals.map((s) => s.source),
    ['VictoriaLogs', 'Tempo', 'AWS'],
  )
  assert.equal(incident.cause.onCall, 'finance-primary')
  assert.equal(incident.downstreamCount, 5)
  assert.deepEqual(
    incident.downstream.filter((r) => !r.symptoms.length).map((r) => r.service),
    ['Notifications'],
  )
  assert.deepEqual(incident.downstream.find((r) => r.service === 'Event stream').sources, ['Jaeger'])
  assert.deepEqual(incident.exposedRoutes.sort(), [
    'Ingress · checkout-public',
    'Ingress · payments-api',
    'Ingress · search-public',
  ])
  assert.equal(incident.runbook.proposedRecovery.length, 1)
  assert.match(incident.runbook.proposedRecovery[0], /Finance to approve/)
  assert.match(incident.runbook.verification[0], /latency returns to baseline/)
  assert.doesNotMatch(JSON.stringify(result), /Runner pool|Build runners|provider-pool-exhaustion/)
  assert.equal(
    ask({ items: items.filter((r) => r.id !== 'ops-demo-ledger-capacity') }).incident.runbook,
    undefined,
  )
  const other = ask({ page: { ...page, topologyQuery: 'domain=Infrastructure&environment=Staging' } })
  assert.equal(other.unavailable, true)
  const recovered = ask({ monitoring: sampleFleet(items, now, 'stabilized') }).incident
  assert.equal(recovered.active, true)
  assert.equal(recovered.cause, 'No cause established')
  assert.equal(recovered.runbook, undefined)
  assert.ok(recovered.upstreamSamples.some((s) => s.observation.includes('100 sampled writes')))
  assert.doesNotMatch(JSON.stringify(recovered), /storage-full|Runner pool/)
})
