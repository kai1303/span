import test from 'node:test'
import assert from 'node:assert/strict'
import { paymentDrill, paymentDrillTopology } from '../src/domains/operations/sampleInfrastructure.ts'
import { topology } from '../src/domains/operations/infrastructure.ts'
import { investigate } from '../src/domains/operations/investigate.ts'
import { matchRunbook, runbooks } from '../src/domains/operations/runbooks.ts'
import { knowledgeMap } from '../src/domains/workspace/knowledgeMap.ts'
import { causeForNode, impactForNode, incidentTrace } from '../src/domains/workspace/incidentTrace.ts'
import { traceGraph } from '../src/domains/workspace/knowledgeTrace.ts'
import { exampleData } from '../src/domains/workspace/sample.ts'

const now = 1800000000000
const service = (id, dependencies = []) => ({
  kind: 'service',
  id,
  title: id,
  service: { teamName: 'Core', dependencies },
})
const outage = {
  id: 'slow',
  kind: 'incident',
  title: 'Checkout slow',
  incident: { serviceId: 'shop', environment: 'Production', at: now - 5000 },
}
const guide = {
  id: 'book',
  kind: 'document',
  title: 'Runbook: Database',
  body: 'Service: ledger\nEnvironment: Production\n## Symptoms\nConnection exhaustion\n## Diagnostics\nInspect the pool\n## Recovery\nEscalate to the owner\n## Verification\nCheck errors',
}
const items = [
  service('shop', ['pay']),
  service('pay'),
  service('ledger'),
  service('mobile', ['shop']),
  outage,
  guide,
]
const snapshot = {
  status: 'ready',
  at: now,
  namespace: 'shop',
  environment: 'Production',
  services: items.filter((r) => r.service).map(({ id }) => ({ name: id, id })),
  missing: [],
  observations: [
    { service: 'pay', to: 'ledger', kind: 'dependsOn', source: 'Kubernetes' },
    { service: 'pay', to: 'ledger', kind: 'dependsOn', source: 'VictoriaMetrics' },
    {
      service: 'ledger',
      kind: 'workload',
      source: 'Kubernetes',
      name: 'ledger',
      text: '1/3 replicas available',
      unhealthy: true,
    },
    {
      service: 'ledger',
      kind: 'application',
      source: 'Argo CD',
      name: 'ledger-prod',
      text: 'Degraded',
      unhealthy: true,
    },
  ],
}
const grafana = {
  synced: now / 1000,
  rows: [{ title: 'ConnectionPoolExhausted', detail: 'active · service=ledger · namespace=shop' }],
}
const live = topology(items, snapshot, grafana, now)

test('follows declared and observed dependencies, ranks corroboration and retrieves the matching recovery', () => {
  const result = investigate(items, outage, live, now)
  assert.equal(result.suspect.id, 'ledger')
  assert.equal(result.suspect.cause, undefined)
  assert.deepEqual(result.suspect.steps[1].sources, ['Kubernetes', 'VictoriaMetrics'])
  assert.deepEqual(
    result.blast.map((p) => p.id),
    ['pay', 'shop', 'mobile'],
  )
  assert.equal(result.suspect.match.book.id, 'book')
  const model = knowledgeMap(items, [], live)
  assert.ok(model.all.some((e) => e.type === 'runbook'))
  assert.ok(model.all.some((e) => e.type === 'workload'))
  assert.equal(traceGraph(model, { from: 'ledger', mode: 'Impact', people: false }).reached.size, 3)
  assert.deepEqual(items[1].service.dependencies, [])
})
test('drops stale, paused, cross-environment, unmapped and wrong namespace signals', () => {
  for (const feed of [
    { ...grafana, paused: true },
    { ...grafana, synced: now / 1000 - 1300 },
    { ...grafana, rows: [{ ...grafana.rows[0], detail: 'active · service=ledger · namespace=test' }] },
  ]) {
    assert.ok(!topology(items, snapshot, feed, now).observations.some((o) => o.source === 'Grafana'))
  }
  assert.equal(topology(items, snapshot, grafana, now + 190000).observations.length, 0)
  assert.equal(
    topology(
      items.filter((r) => r.id !== 'ledger'),
      snapshot,
      grafana,
      now,
    ).observations.length,
    0,
  )
  const staging = topology(items, { ...snapshot, environment: 'Staging' }, grafana, now)
  assert.equal(investigate(items, outage, staging, now).upstream.length, 2)
  assert.equal(
    investigate(items, { ...outage, incident: { ...outage.incident, resolvedAt: now } }, live, now).active,
    false,
  )
  assert.equal(
    knowledgeMap(items, [], staging).links.some((e) => e.from === 'pay' && e.to === 'ledger'),
    false,
  )
})
test('the downstream preview follows dependency order and keeps local symptoms separate from the lead', () => {
  const state = topology(
    items,
    {
      ...snapshot,
      observations: [
        ...snapshot.observations,
        {
          service: 'mobile',
          source: 'Loki',
          kind: 'alert',
          text: 'Retries increasing',
          unhealthy: true,
        },
      ],
    },
    undefined,
    now,
  )
  const trace = incidentTrace(knowledgeMap(items, [], state), items, state, outage.id, now)
  const mobile = impactForNode(trace, 'mobile')
  assert.deepEqual(mobile.path, ['mobile', 'shop', 'pay', 'ledger'])
  assert.deepEqual(
    mobile.steps.map((e) => e.from),
    ['mobile', 'shop', 'pay'],
  )
  assert.deepEqual(mobile.steps.at(-1).sources, ['Kubernetes', 'VictoriaMetrics'])
  assert.equal(mobile.reported, false)
  assert.deepEqual(
    mobile.signals.map((s) => s.text),
    ['Retries increasing'],
  )
  assert.equal(impactForNode(trace, 'shop').reported, true)
  assert.equal(impactForNode(trace, 'ledger'), undefined)
  assert.equal(impactForNode(trace, guide.id), undefined)
  assert.deepEqual(impactForNode(trace, 'mobile').path, mobile.path)
  const stale = topology(items, snapshot, undefined, now + 240000)
  const unknown = incidentTrace(knowledgeMap(items, [], stale), items, stale, outage.id, now + 240000)
  assert.equal(unknown.lead, false)
  assert.deepEqual(impactForNode(unknown, 'mobile').path, ['mobile', 'shop'])
  assert.deepEqual(impactForNode(unknown, 'mobile').signals, [])
})

test('cycles terminate and a valid recorded deployment takes precedence over hypotheses', () => {
  const release = {
    id: 'v2',
    title: 'v2',
    kind: 'deployment',
    deployment: { at: now - 6000, outcome: 'Deployed', serviceId: 'shop', environment: 'Production' },
  }
  const linked = { ...outage, incident: { ...outage.incident, causedBy: 'v2' } }
  const rows = [
    ...items.filter((r) => !['slow', 'ledger'].includes(r.id)),
    linked,
    service('ledger', ['shop']),
    release,
  ]
  const result = investigate(rows, linked, live, now)
  assert.equal(result.suspect.cause.id, 'v2')
  const trace = incidentTrace(knowledgeMap(rows, [], live), rows, live, linked.id, now)
  assert.equal(causeForNode(trace, 'v2').confirmed.id, 'v2')
  assert.equal(causeForNode(trace, 'shop'), undefined)
  assert.deepEqual(impactForNode(trace, 'shop').path, ['shop', 'v2'])
  assert.deepEqual(impactForNode(trace, 'mobile').path, ['mobile', 'shop', 'v2'])
  assert.equal(trace.descriptions.get('v2'), 'Recorded cause')
  assert.equal(trace.descriptions.get('shop'), 'Affected service')
  assert.ok([...trace.links].some((l) => l.relation === 'causedBy' && l.to === 'v2'))
  assert.deepEqual(result.blast.map((x) => x.id).sort(), ['ledger', 'mobile', 'pay'])
  for (const patch of [
    { environment: 'Staging' },
    { outcome: 'Pipeline failed' },
    { at: now },
    { serviceId: 'mobile' },
  ]) {
    const other = rows.map((r) =>
      r === release ? { ...release, deployment: { ...release.deployment, ...patch } } : r,
    )
    assert.equal(investigate(other, linked, live, now).suspect.cause, undefined)
  }
})
test('private or ambiguous procedures are withheld and the example matches a concrete guide', () => {
  const books = runbooks(items)
  assert.equal(runbooks([...items.slice(0, -1), { ...guide, sourceId: 'missing' }]).length, 0)
  assert.equal(matchRunbook(books, 'ledger', 'Staging', ['connection saturation']), undefined)
  assert.equal(
    matchRunbook([...books, ...books], 'ledger', 'Production', ['connection saturation']),
    undefined,
  )
  assert.equal(matchRunbook(books, 'ledger', 'Production', ['disk full']), undefined)
  const rows = exampleData('2026-12-28').items
  const incident = rows.find((r) => r.id === 'ops-incident-0')
  assert.equal(
    investigate(
      rows,
      incident,
      topology(rows, { status: 'disabled' }, undefined, now),
      incident.incident.at + 1,
    ).suspect.match.book.id,
    'ops-checkout-guide',
  )
})

test('current approved dependencies extend the blast radius and unrelated incidents cannot supply a cause', () => {
  const other = { ...outage, id: 'other', incident: { ...outage.incident, causedBy: 'old' } }
  const deployment = {
    id: 'old',
    kind: 'deployment',
    deployment: { serviceId: 'shop', environment: 'Production', at: now - 60000, outcome: 'Deployed' },
  }
  const rows = [...items, other, deployment, service('consumer'), service('former')]
  const claim = {
    subjectId: 'consumer',
    objectId: 'shop',
    relation: 'dependsOn',
    approved: true,
    app: 'slack',
  }
  const result = investigate(
    rows,
    outage,
    { ...live, claims: [claim, { ...claim, subjectId: 'former', temporalStatus: 'past' }] },
    now,
  )
  assert.equal(result.suspect.id, 'ledger')
  assert.equal(result.upstream[0].cause, undefined)
  assert.ok(result.blast.some((p) => p.id === 'consumer'))
  assert.ok(!result.blast.some((p) => p.id === 'former'))
})

test('automatic investigation connects route impact to sampled dependencies, cloud and log evidence', () => {
  const observations = [
    { kind: 'route', source: 'Ingress', service: 'shop', name: 'store', text: 'Ready endpoints · 1' },
    { kind: 'dependsOn', source: 'Tempo', service: 'shop', to: 'ledger', text: 'Parent and child' },
    {
      kind: 'cloud',
      source: 'AWS',
      service: 'ledger',
      name: 'RDS · main',
      text: 'DB instance storage-full',
      unhealthy: true,
    },
    { kind: 'alert', source: 'Loki', service: 'ledger', text: '17 error logs', unhealthy: true },
    { kind: 'gap', source: 'AWS', service: 'pay', text: 'Resource health unavailable' },
  ]
  const state = topology(items, { ...snapshot, observations }, undefined, now)
  const report = investigate(items, outage, state, now)
  assert.equal(report.suspect.id, 'ledger')
  assert.deepEqual(report.routes, ['Ingress · store'])
  assert.deepEqual(
    report.blast.map((p) => p.id),
    ['shop', 'mobile'],
  )
  assert.match(report.checks.join(' '), /storage headroom/)
  assert.match(report.checks.join(' '), /error count/)
  const graph = knowledgeMap(items, [], state)
  assert.ok(graph.links.some((l) => l.predicate === 'routesTo' && l.to === 'shop'))
  assert.ok(graph.links.some((l) => l.predicate === 'usesCloudResource' && l.from === 'ledger'))
  const closed = investigate(
    items,
    { ...outage, incident: { ...outage.incident, resolvedAt: now } },
    state,
    now,
  )
  assert.deepEqual(closed.checks, [])
  assert.deepEqual(closed.routes, [])
})

test('payment drill shows the ledger signals, both exposed routes and a scoped recovery until resolved', () => {
  const existing = exampleData('2026-12-28').items
  assert.equal(paymentDrillTopology(existing, now), undefined)
  const [guide, incident] = paymentDrill(now)
  const records = [...existing, guide, incident]
  const state = paymentDrillTopology(records, now)
  const report = investigate(records, incident, state, now)
  assert.equal(report.suspect.id, 'ops-ledger')
  assert.equal(report.suspect.match.book.id, guide.id)
  assert.deepEqual(
    report.suspect.signals.map((s) => s.source),
    ['VictoriaLogs', 'Tempo', 'AWS'],
  )
  assert.deepEqual(
    report.blast.map((s) => s.id),
    ['ops-payments', 'ops-checkout'],
  )
  assert.equal(report.routes.length, 2)
  const model = knowledgeMap(records, [], state)
  const trace = incidentTrace(model, records, state, incident.id, now)
  assert.equal(causeForNode(trace, 'ops-ledger').suspect.match.book.id, guide.id)
  assert.equal(causeForNode(trace, trace.resource).suspect.match.book.id, guide.id)
  assert.equal(causeForNode(trace, 'ops-checkout'), undefined)
  assert.deepEqual(impactForNode(trace, 'ops-checkout').path, [
    'ops-checkout',
    'ops-payments',
    'ops-ledger',
    trace.resource,
  ])
  assert.deepEqual(impactForNode(trace, 'ops-checkout').signals, [])
  assert.equal(impactForNode(trace, 'ops-payments').signals[0].text, 'High authorization latency')
  assert.equal(trace.descriptions.size, 5)
  assert.equal(trace.descriptions.get('ops-ledger'), 'Suspected root cause')
  assert.equal(trace.descriptions.get('ops-payments'), 'Affected service')
  assert.equal(trace.descriptions.get('ops-checkout'), 'Potential impact')
  assert.match(model.entries.get(trace.resource).label, /RDS · ledger-primary/)
  assert.equal(trace.descriptions.get(trace.resource), 'DB instance storage-full')
  assert.deepEqual([...trace.links].map((l) => l.predicate ?? l.relation).sort(), [
    'affects',
    'dependsOn',
    'dependsOn',
    'usesCloudResource',
  ])
  assert.ok([...trace.links].every((l) => model.links.includes(l)))
  assert.equal(incidentTrace(model, records, state, guide.id, now), undefined)
  incident.incident.resolvedAt = now
  const after = incidentTrace(model, records, state, incident.id, now)
  assert.equal(after.lead, false)
  assert.equal(causeForNode(after, 'ops-ledger'), undefined)
  assert.deepEqual(impactForNode(after, 'ops-payments').path, ['ops-payments'])
  assert.deepEqual(impactForNode(after, 'ops-payments').signals, [])
  assert.ok(!after.ids.has('ops-ledger'))
  assert.equal(paymentDrillTopology(records, now), undefined)
})

test('EM discovers typed resources, validates incident scope and expires the projection', async () => {
  const { signatures } = await import('../src/domains/workspace/graphSchema.ts')
  const { knowledgeIndex } = await import('../src/domains/workspace/knowledgeIndex.ts')
  const declaration = {
    service: 'shop',
    kind: 'discovery',
    source: 'Kubernetes',
    text: 'Declared resource metadata',
    discovery: {
      microservice: 'storefront',
      publishes: ['orders'],
      external: 'carrier',
      sla: 'order-contract',
      slo: 'orders-available',
      budget: 'monthly',
      rotation: 'checkout-primary',
      incident: 'slow',
      cause: 'disk-full',
      postmortem: 'review-45',
    },
  }
  const capture = {
    ...snapshot,
    context: 'east',
    discoveries: [
      declaration,
      {
        ...declaration,
        service: 'ledger',
        discovery: { pod: 'ledger-42', node: 'worker-2', containers: ['api', 'proxy'] },
      },
      {
        ...declaration,
        source: 'Tempo',
        service: 'ledger',
        discovery: { pod: 'ledger-42', runtimeContainer: 'api', consumes: ['orders'], cache: 'redis-prod' },
      },
      { ...declaration, service: 'pay', discovery: { incident: 'slow', cause: 'wrong-service' } },
      { ...declaration, service: 'unknown', discovery: { cache: 'private-cache' } },
    ],
    observations: [
      ...snapshot.observations,
      {
        kind: 'route',
        service: 'shop',
        source: 'Ingress',
        name: 'front',
        discovery: { balancers: ['front.example.test'] },
      },
      {
        kind: 'cloud',
        service: 'ledger',
        source: 'AWS',
        name: 'RDS · primary',
        discovery: { vpc: 'vpc-12345678' },
      },
    ],
  }
  const monitoring = topology(
    items,
    capture,
    {
      ...grafana,
      rows: [
        {
          title: 'Latency',
          detail:
            'active · service=shop · namespace=shop · cluster=east · slo=orders-available · error_budget=monthly',
        },
      ],
    },
    now,
  )
  const index = knowledgeIndex()
  const model = index(items, [], monitoring)
  const types = [
    'microservice',
    'queue',
    'cache',
    'data flow',
    'external dependency',
    'pod',
    'node',
    'container',
    'vpc',
    'load balancer',
    'dns',
    'slo',
    'sla',
    'error budget',
    'root cause',
    'postmortem',
    'on-call rotation',
  ]
  for (const type of types)
    assert.ok(
      model.all.some((e) => e.type === type),
      type,
    )
  assert.doesNotMatch(JSON.stringify(model.all), /wrong-service|private-cache/)
  const found = model.links.filter(
    (e) =>
      e.predicate && e.observation && [e.from, e.to].some((id) => types.includes(model.entries.get(id).type)),
  )
  assert.equal(found.length, 26, found.map((e) => e.predicate).join(','))
  for (const edge of found) {
    const signature = signatures.find((s) => s.id === edge.predicate)
    const type = (id) => model.entries.get(id).row?.kind ?? model.entries.get(id).type
    assert.ok(
      signature.from.includes(type(edge.from)) && signature.to.includes(type(edge.to)),
      edge.predicate,
    )
  }
  assert.equal(found.filter((e) => e.predicate === 'runsService').length, 1)
  assert.equal(found.find((e) => e.predicate === 'monitorsTarget').observation.source, 'Grafana')
  assert.ok(
    !index(
      items.filter((r) => r !== outage),
      [],
      monitoring,
    ).all.some((e) => e.type === 'root cause'),
  )
  assert.ok(
    !index(items, [], topology(items, capture, grafana, now + 180000)).all.some((e) =>
      types.includes(e.type),
    ),
  )
  const stage = topology(items, { ...capture, environment: 'Staging' }, undefined, now)
  assert.ok(!index(items, [], stage).all.some((e) => types.includes(e.type)))
  const scoped = index(items, [], stage, 'infrastructure')
  assert.ok(scoped.all.some((e) => e.type === 'pod'))
  assert.ok(!scoped.all.some((e) => e.type === 'root cause'))
})

test('agent retrieves current EM resources by name and sends only scoped provider-backed steps', async () => {
  const { requestBody } = await import('../src/shell/agentClient.ts')
  const { source } = await import('./graph-retrieval-fixture.mjs')
  const monitoring = topology(
    items,
    {
      ...snapshot,
      context: 'east',
      discoveries: [
        {
          kind: 'discovery',
          service: 'ledger',
          source: 'Tempo',
          text: 'sensitive raw text',
          discovery: { cache: 'redis-orders' },
        },
      ],
    },
    undefined,
    now,
  )
  const ask = (patch = {}) =>
    requestBody(
      {
        ...source,
        items: items.map((row) => ({ body: '', ...row })),
        claims: [],
        role: 'em',
        monitoring,
        ...patch,
      },
      { attached: true, question: 'Which services use redis-orders?', history: [] },
      'codex',
    ).context
  const result = ask()
  assert.ok(
    result.graphTrace.path.some(
      (e) => e.relation === 'usesCache' && e.source === 'Tempo' && e.from.title === 'ledger',
    ),
  )
  assert.doesNotMatch(JSON.stringify(result), /sensitive raw text/)
  assert.doesNotMatch(JSON.stringify(ask({ role: 'ic' })), /redis-orders/)
  assert.doesNotMatch(
    JSON.stringify(ask({ page: { ...source.page, topologyQuery: 'environment=Staging' } })),
    /redis-orders/,
  )
})
