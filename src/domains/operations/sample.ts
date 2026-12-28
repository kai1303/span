import { draftItem, type RecordItem } from '../../workspace.ts'
import type { Service } from './domain.ts'

export function sampleOperations(today: string, existing: RecordItem[]) {
  const base = new Date(today + 'T09:40').getTime()
  const minute = 60000
  const rows: RecordItem[] = []
  const services: [string, string, string, Service['tier'], string[], string][] = [
    [
      'checkout',
      'Checkout API',
      'Commerce',
      'Critical',
      ['payments', 'identity'],
      'Coordinates checkout sessions and payment authorization.',
    ],
    [
      'payments',
      'Payment gateway',
      'Commerce',
      'Critical',
      ['ledger'],
      'Routes authorizations and refunds to payment providers.',
    ],
    ['identity', 'Identity', 'Platform', 'Critical', [], 'Issues and validates sign-in tokens.'],
    ['ledger', 'Ledger', 'Finance', 'Critical', [], 'Tracks account balances and reconciliation.'],
    [
      'events',
      'Event stream',
      'Platform',
      'Standard',
      [],
      'Streams application events to downstream consumers.',
    ],
    [
      'search',
      'Search index',
      'Discovery',
      'Standard',
      ['events'],
      'Indexes products and serves search requests.',
    ],
    [
      'notify',
      'Notifications',
      'Engagement',
      'Standard',
      ['events'],
      'Sends transactional email and push notifications.',
    ],
    ['build', 'Build runners', 'Platform', 'Internal', [], 'Runs continuous integration jobs.'],
  ]
  services.forEach(([key, title, teamName, tier, deps, body], index) => {
    const id = 'ops-' + key
    const owner = index % 2 ? 'leo' : 'maya'
    rows.push({
      ...draftItem('service'),
      id,
      title,
      body,
      status: 'In Progress',
      updated: base - 65 * 86400000,
      owner: existing.some((x) => x.id === owner && x.kind === 'person') ? owner : undefined,
      service: {
        teamName,
        tier,
        dependencies: deps.map((x) => 'ops-' + x),
        repository: 'https://github.com/span-example/' + key,
        runbook: 'https://example.org/runbooks/' + key,
      },
    })
  })
  for (let n = 0; n < 50; n++) {
    const [, title] = services[n % 8]
    const serviceId = rows[n % 8].id
    const at = base - minute * (36 + n * 1642)
    const id = 'ops-release-' + n
    const environment = n % 10 === 9 ? 'Staging' : 'Production'
    const failed = [0, 4, 12, 23, 29, 33, 37, 47].includes(n)
    const rollback = n === 12 || n === 33
    const committedAt = at - (55 + ((n * 107) % 1100)) * minute
    const revision = (0xa251fc7 - n * 10913).toString(16)
    const fixes = [15, 25].includes(n) ? 'ops-incident-' + (n + 8) : undefined
    rows.push({
      ...draftItem('deployment'),
      id,
      title: 'v2.' + (51 - n) + '.' + (fixes ? 1 : 0),
      status: 'Completed',
      updated: at,
      body: fixes ? 'Emergency patch for ' + title : 'Release ' + title,
      deployment: {
        at,
        committedAt,
        serviceId,
        environment,
        revision,
        fixes,
        outcome: rollback ? 'Rolled back' : n === 9 ? 'Pipeline failed' : 'Deployed',
      },
    })
    if (failed) {
      const resolvedAt = n === 0 ? undefined : at + (30 + n * 2) * minute
      rows.push({
        ...draftItem('incident'),
        id: 'ops-incident-' + n,
        title: (
          {
            0: 'Elevated checkout latency',
            4: 'Consumer lag above threshold',
            12: 'Event delivery delayed',
            23: 'Runners unable to claim jobs',
            29: 'Search results incomplete',
            33: 'Authorization timeouts',
            37: 'Index refresh lag',
            47: 'Runner pool exhausted',
          } as Record<number, string>
        )[n],
        body: 'Review the rollout and compare error rates with the previous revision.',
        updated: resolvedAt ?? at + minute * 5,
        status: resolvedAt ? 'Completed' : 'In Progress',
        incident: {
          at: at + 5 * minute,
          serviceId,
          environment,
          causedBy: id,
          severity: n % 3 ? 'SEV3' : 'SEV2',
          resolvedAt,
        },
      })
    }
  }
  return rows
}
