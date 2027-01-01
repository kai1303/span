import { draftItem, type RecordItem } from '../../workspace.ts'
import { topology, type Observation } from './infrastructure.ts'

const incidentId = 'ops-demo-payment-timeouts'
const payments = 'ops-payments'
const ledger = 'ops-ledger'
const checkout = 'ops-checkout'

export function paymentDrill(now: number): RecordItem[] {
  const at = now - 8 * 60_000
  return [
    {
      ...draftItem('document'),
      id: 'ops-demo-ledger-capacity',
      title: 'Runbook: Ledger storage pressure',
      updated: at - 86400000,
      body: [
        'Service: ' + ledger,
        'Environment: Production',
        '## Symptoms',
        'Storage full',
        '## Diagnostics',
        'Compare free storage on ledger-primary with the last successful batch of writes.',
        '## Recovery',
        'Ask Finance to approve a storage increase before retrying failed writes.',
        '## Verification',
        'Confirm ledger writes succeed and payment authorization latency returns to baseline.',
      ].join('\n\n'),
    },
    {
      ...draftItem('incident'),
      id: incidentId,
      title: 'Payment authorizations timing out',
      status: 'In Progress',
      updated: at,
      body: 'Simulated incident · Checkout requests reach the payment gateway, but some authorizations time out before the ledger confirms the write.',
      incident: { serviceId: payments, environment: 'Production', at, severity: 'SEV2' },
    },
  ]
}

// Replay only while the isolated exercise is open. Never query the real providers.
export function paymentDrillTopology(items: RecordItem[], now: number) {
  const event = items.find((r) => r.id === incidentId)?.incident
  if (
    !event ||
    event.serviceId !== payments ||
    event.environment !== 'Production' ||
    event.at > now ||
    (event.resolvedAt ?? Infinity) <= now
  )
    return
  const observations: Observation[] = [
    {
      service: checkout,
      kind: 'route',
      source: 'Ingress',
      name: 'checkout-public',
      text: 'Ready endpoints · 4',
    },
    {
      service: checkout,
      kind: 'dependsOn',
      source: 'Tempo',
      to: payments,
      text: 'Parent and child spans in a sampled trace',
    },
    {
      service: payments,
      kind: 'route',
      source: 'Ingress',
      name: 'payments-api',
      text: 'Ready endpoints · 3',
    },
    {
      service: payments,
      kind: 'workload',
      source: 'Kubernetes',
      name: 'payments',
      text: '3/3 replicas available',
    },
    {
      service: payments,
      kind: 'alert',
      source: 'VictoriaMetrics',
      text: 'High authorization latency',
      unhealthy: true,
    },
    {
      service: payments,
      kind: 'dependsOn',
      source: 'Tempo',
      to: ledger,
      text: 'Parent and child spans in a sampled trace',
    },
    {
      service: ledger,
      kind: 'workload',
      source: 'Kubernetes',
      name: 'ledger',
      text: '2/2 replicas available',
    },
    {
      service: ledger,
      kind: 'alert',
      source: 'VictoriaLogs',
      text: '37 error logs in the last 5 minutes · storage full',
      unhealthy: true,
    },
    {
      service: ledger,
      kind: 'alert',
      source: 'Tempo',
      text: '8 sampled spans · 6 failed · 7 took at least 1 s',
      unhealthy: true,
    },
    {
      service: ledger,
      kind: 'cloud',
      source: 'AWS',
      name: 'RDS · ledger-primary',
      text: 'DB instance storage-full',
      unhealthy: true,
    },
  ]
  const services = [checkout, payments, ledger].map((id) => ({ id, name: id.slice(4) }))
  return topology(
    items,
    {
      status: 'ready',
      context: 'demo-east',
      namespace: 'shop-demo',
      environment: 'Production',
      at: now,
      services,
      missing: [],
      observations,
    },
    undefined,
    now,
  )
}
