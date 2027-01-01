import type { RecordItem } from '../../workspace.ts'
import { trackIncidents } from './incidentRecovery.ts'
import { topology, type Topology, type Observation } from './infrastructure.ts'
import { paymentDrillTopology } from './sampleInfrastructure.ts'

// A reproducible EM example. Feed the same metadata shape as the readers through
// the normal scope, freshness and graph projection rules. Never register records.
const services = [
  ['checkout', 'cart-coordinator', 'checkout-sessions', 'checkout-latency', 'commerce-primary'],
  ['payments', 'authorization-router', 'payment-tokens', 'authorization-success', 'commerce-primary'],
  ['identity', 'token-issuer', 'session-keys', 'login-availability', 'identity-primary'],
  ['ledger', 'journal-writer', 'balances', 'posting-latency', 'finance-primary'],
  ['events', 'event-relay', 'event-offsets', 'event-freshness', 'streaming-primary'],
  ['search', 'index-builder', 'search-results', 'query-latency', 'discovery-primary'],
  ['notify', 'receipt-sender', 'delivery-dedup', 'receipt-delivery', 'messaging-primary'],
  ['build', 'runner-pool', 'build-artifacts', 'job-start-time', 'platform-primary'],
] as const

const reviews = [
  ['payments', 33, 'provider-pool-exhaustion', 'authorization-review'],
  ['events', 4, 'partition-skew', 'consumer-lag-review'],
  ['events', 12, 'schema-mismatch', 'event-delivery-review'],
  ['build', 23, 'runner-token-expiry', 'runner-access-review'],
  ['search', 37, 'stalled-index-merge', 'index-refresh-review'],
  ['build', 47, 'worker-quota-limit', 'runner-capacity-review'],
] as const

type Phase = 'cascade' | 'stabilized' | 'verified'

export function sampleFleet(items: RecordItem[], now: number, phase?: Phase): Topology {
  if (!phase) return sampleSnapshot(items, now)
  // Replay prior collections in memory so a deep link always reproduces the same history.
  const phases: Phase[] = ['cascade']
  if (phase !== 'cascade') phases.push('stabilized', 'stabilized')
  if (phase === 'verified') phases.push('verified', 'verified')
  let recovery: NonNullable<Topology['recovery']> = []
  const replay = phases.map((step, index) => {
    const at = now - (phases.length - 1 - index) * 60_000
    const snapshot = sampleSnapshot(items, at, step)
    recovery = trackIncidents(items, snapshot, at, recovery)
    return { ...snapshot, recovery }
  })
  return replay.at(-1)!
}

function sampleSnapshot(items: RecordItem[], now: number, phase?: Phase) {
  const drill = paymentDrillTopology(items, now)
  const observations: Observation[] = [...(drill?.observations ?? [])]
  const discoveries: Observation[] = []
  const id = (name: string) => 'ops-' + name
  const discover = (
    name: string,
    source: Observation['source'],
    discovery: NonNullable<Observation['discovery']>,
  ) =>
    discoveries.push({
      service: id(name),
      source,
      kind: 'discovery',
      text: 'Simulated · ' + source + ' metadata',
      discovery,
    })

  for (const [index, [name, microservice, cache, slo, rotation]] of services.entries()) {
    const service = id(name)
    discover(name, 'Kubernetes', { microservice, rotation })
    discover(name, 'Argo CD', { slo, sla: name + '-agreement', budget: 'monthly' })
    discover(name, 'Tempo', { cache })
    const replicas = name === 'payments' ? 3 : 2
    if (!observations.some((row) => row.service === service && row.kind === 'workload'))
      observations.push({
        service,
        kind: 'workload',
        source: 'Kubernetes',
        name,
        text: replicas + '/' + replicas + ' replicas available',
      })
    observations.push({
      service,
      kind: 'application',
      source: 'Argo CD',
      name: name + '-production',
      text: 'Synced · Healthy',
    })
    for (let i = 0; i < replicas; i++) {
      const pod = name + '-prod-' + (i + 1)
      const node = 'worker-east-' + (1 + ((index * 2 + i) % 6))
      discover(name, 'Kubernetes', {
        pod,
        node,
        containers: name === 'payments' ? [microservice, 'telemetry'] : [microservice],
      })
      discover(name, 'Tempo', { pod, runtimeContainer: microservice })
    }
    for (const row of observations)
      if (row.service === service && row.source === 'VictoriaMetrics' && row.kind === 'alert')
        row.discovery = { slo, budget: 'monthly' }
  }
  for (const [publisher, queue, ...consumers] of [
    ['checkout', 'order-events', 'payments', 'events'],
    ['payments', 'payment-captured', 'ledger', 'notify'],
    ['ledger', 'journal-posted', 'events'],
    ['events', 'catalog-changes', 'search'],
    ['events', 'receipt-requests', 'notify'],
    ['identity', 'session-revoked', 'checkout'],
    ['build', 'release-events', 'events'],
  ]) {
    discover(publisher, 'Tempo', { publishes: [queue] })
    for (const consumer of consumers) discover(consumer, 'Jaeger', { consumes: [queue] })
  }
  for (const [name, external] of [
    ['payments', 'card-network'],
    ['identity', 'login-provider'],
    ['notify', 'mail-relay'],
    ['build', 'artifact-registry'],
  ])
    discover(name, 'Kubernetes', { external })
  for (const [name, peer] of [
    ['checkout', 'payments'],
    ['checkout', 'identity'],
    ['payments', 'ledger'],
    ['search', 'events'],
    ['notify', 'events'],
  ]) {
    if (!observations.some((r) => r.service === id(name) && r.to === id(peer)))
      observations.push({
        service: id(name),
        kind: 'dependsOn',
        to: id(peer),
        source: 'Tempo',
        text: 'Sampled request spans',
      })
  }
  for (const name of ['checkout', 'payments', 'identity', 'search']) {
    const service = id(name)
    const discovery = { balancers: [name + '.edge.example.test'] }
    const route = observations.find((row) => row.kind === 'route' && row.service === service)
    if (route) route.discovery = discovery
    else
      observations.push({
        service,
        kind: 'route',
        source: 'Ingress',
        name: name + '-public',
        text: 'Ready endpoints · 2',
        discovery,
      })
  }
  for (const [name, vpc] of [
    ['ledger', 'vpc-00000abc'],
    ['payments', 'vpc-00000abc'],
    ['identity', 'vpc-00000def'],
    ['search', 'vpc-00000def'],
  ]) {
    const service = id(name)
    const resource = observations.find((row) => row.kind === 'cloud' && row.service === service)
    if (resource) resource.discovery = { vpc }
    else
      observations.push({
        service,
        kind: 'cloud',
        source: 'AWS',
        name: 'RDS · ' + name + '-primary',
        text: 'DB instance available',
        discovery: { vpc },
      })
  }
  for (const [name, number, cause, postmortem] of reviews) {
    const incident = 'ops-incident-' + number
    const resolved = items.find((r) => r.id === incident)?.incident?.resolvedAt
    if (resolved && resolved <= now) discover(name, 'Kubernetes', { incident, cause, postmortem })
  }
  if (drill && phase) {
    // The relay reads the ledger watermark. Its consumers have different levels of exposure.
    observations.push(
      {
        service: id('events'),
        to: id('ledger'),
        kind: 'dependsOn',
        source: 'Jaeger',
        text: 'Watermark reads in sampled spans',
      },
      {
        service: id('build'),
        source: 'VictoriaMetrics',
        kind: 'alert',
        text: 'Runner pool saturation',
        unhealthy: true,
      },
    )
    if (phase === 'cascade') {
      observations.push(
        {
          service: id('checkout'),
          source: 'Grafana',
          kind: 'alert',
          text: 'Checkout p99 6.8 s · 18% 504 responses',
          unhealthy: true,
        },
        {
          service: id('events'),
          source: 'Jaeger',
          kind: 'alert',
          text: 'Watermark reads timing out on Ledger',
          unhealthy: true,
        },
        {
          service: id('events'),
          source: 'VictoriaMetrics',
          kind: 'alert',
          text: 'Consumer lag 14 minutes',
          unhealthy: true,
        },
        {
          service: id('search'),
          source: 'Grafana',
          kind: 'alert',
          text: 'Index refresh 12 minutes behind',
          unhealthy: true,
        },
      )
    } else {
      // A separate counterfactual snapshot. No mitigation is performed and the incident stays open.
      for (const row of observations) {
        if (row.service === id('ledger') && row.kind === 'cloud') {
          row.unhealthy = false
          row.healthy = true
          row.text = 'DB instance available'
        }
      }
      for (let i = observations.length - 1; i >= 0; i--) {
        const row = observations[i]
        if (row.kind === 'alert' && [id('ledger'), id('payments')].includes(row.service))
          observations.splice(i, 1)
      }
      if (phase === 'verified') {
        for (const [name, text] of [
          ['checkout', 'Checkout p99 250 ms · 0 timeouts'],
          ['events', 'Watermark reads successful · consumer lag 0 s'],
          ['search', 'Index refresh current'],
          ['notify', 'Receipt delivery successful'],
        ])
          observations.push({ service: id(name), source: 'Jaeger', kind: 'trace', text })
      }
      observations.push(
        { service: id('ledger'), source: 'Tempo', kind: 'trace', text: '100 sampled writes · 0 failed' },
        {
          service: id('payments'),
          source: 'Tempo',
          kind: 'trace',
          text: '100 sampled authorizations · 0 failed',
        },
      )
    }
  }
  for (const row of observations) {
    if (row.kind === 'trace') {
      row.healthy = true
      row.sampleAt = now - 1000
    }
  }
  return topology(
    items,
    {
      status: 'ready',
      at: now,
      context: 'demo-east',
      namespace: 'shop-demo',
      environment: 'Production',
      services: services.map(([name]) => ({ id: id(name), name })),
      metricsEnabled: true,
      sources: ['Grafana', 'Tempo', 'Jaeger', 'VictoriaLogs'].map((name) => ({ name })),
      missing: [],
      observations,
      discoveries,
    },
    undefined,
    now,
  )
}
