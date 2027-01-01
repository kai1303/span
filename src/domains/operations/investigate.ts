import { usableClaims } from '../workspace/reviewedKnowledge.ts'
import { graphSignature } from '../workspace/graphSchema.ts'
import type { RecordItem } from '../../workspace.ts'
import { reportable } from '../insights/privacy.ts'
import { catalog } from './catalog.ts'
import { serviceScope, type Observation, type Topology } from './infrastructure.ts'
import { matchRunbook, runbooks, type Environment } from './runbooks.ts'

// Read-only checks for the lead, independent of any proposed runbook action.
function check(row: Observation): string | undefined {
  switch (row.source) {
    case 'VictoriaLogs':
    case 'Loki':
      return 'Compare the five-minute error count with the previous window and inspect the most frequent error in the log viewer.'
    case 'Jaeger':
    case 'Tempo':
      return 'Follow the sampled trace to the first failing or slow child span and compare its timing with the caller.'
    case 'Ingress':
      return 'Check the backend Service selector, ready endpoints and pod readiness probes.'
    case 'Gateway API':
      return 'Check the HTTPRoute parent conditions, listener attachment and backend references.'
    case 'AWS':
      if (row.name?.startsWith('RDS'))
        return 'Check the DB instance status, storage headroom and recent RDS events.'
      if (row.name?.startsWith('ELB'))
        return 'Compare target health reasons with the health check port, path and pod readiness.'
      if (row.name?.startsWith('EKS'))
        return 'Review EKS cluster health issues and recent control plane changes.'
  }
}

type Edge = { from: string; to: string; sources: string[] }
type Path = { id: string; steps: Edge[] }
// Traverse only dependency edges. Ownership and shared projects never imply impact.
function paths(start: string, edges: Edge[], reverse = false) {
  const index = new Map<string, Edge[]>()
  for (const edge of edges) {
    const key = reverse ? edge.to : edge.from
    const list = index.get(key) ?? []
    list.push(edge)
    index.set(key, list)
  }
  const queue: Path[] = [{ id: start, steps: [] }]
  const seen = new Set([start])
  for (const path of queue) {
    for (const edge of index.get(path.id) ?? []) {
      const id = reverse ? edge.from : edge.to
      if (seen.has(id)) continue
      seen.add(id)
      queue.push({ id, steps: [...path.steps, edge] })
    }
  }
  return queue
}

export function investigate(
  items: RecordItem[],
  focus: RecordItem,
  live: Topology,
  now: number,
  scope?: Environment,
) {
  const visible = reportable(items)
  const c = catalog(visible, now)
  const incident = focus.incident
  const root = incident?.serviceId ?? focus.id
  if (!c.byId.get(root)?.service || !c.byId.has(focus.id)) return
  live = serviceScope(live, root)
  const environment = incident?.environment ?? scope ?? live.environment ?? 'Production'
  const active = !incident || (incident.at <= now && (incident.resolvedAt ?? Infinity) > now)
  const observations = active && live.environment === environment ? live.observations : []
  const links = new Map<string, Edge>()
  function add(from: string, to: string, source: string) {
    if (from === to || !c.byId.get(from)?.service || !c.byId.get(to)?.service) return
    const key = JSON.stringify([from, to])
    const edge = links.get(key) ?? { from, to, sources: [] as string[] }
    if (!edge.sources.includes(source)) edge.sources.push(source)
    links.set(key, edge)
  }
  for (const s of c.services) for (const dep of s.service.dependencies ?? []) add(s.id, dep, 'Catalog')
  for (const claim of usableClaims(visible, live.claims ?? [])) {
    if (!claim.subjectId || !claim.objectId) continue
    if (
      claim.relation === 'dependsOn' ||
      (claim.relation === 'custom' && claim.pattern && graphSignature(claim.pattern)?.id === 'calls')
    )
      add(claim.subjectId, claim.objectId, 'Approved · ' + claim.app)
  }
  for (const o of observations) if (o.kind === 'dependsOn' && o.to) add(o.service, o.to, o.source)
  const edges = [...links.values()]
  // Downstream symptoms can explain impact, but never rank as upstream causes.
  const signalsByService = new Map<string, Observation[]>()
  for (const row of observations) {
    if (!row.unhealthy || row.kind === 'dependsOn') continue
    const signals = signalsByService.get(row.service) ?? []
    signals.push(row)
    signalsByService.set(row.service, signals)
  }
  const books = runbooks(items)
  const upstream = paths(root, edges).map((path) => {
    const id = path.id
    const rows = observations.filter((r) => r.service === id && r.kind !== 'dependsOn')
    const signals = signalsByService.get(id) ?? []
    const outages = c.incidents.filter((r) => {
      const i = r.incident
      if (incident && id === root && r.id !== focus.id) return false
      return (
        i.serviceId === id &&
        i.environment === environment &&
        (active ? i.at <= now && (i.resolvedAt ?? Infinity) > now : r.id === focus.id)
      )
    })
    const cause = c.deployments.find(
      (r) =>
        r.deployment.environment === environment &&
        r.deployment.serviceId === id &&
        r.deployment.outcome !== 'Pipeline failed' &&
        outages.some((o) => o.incident.causedBy === r.id && r.deployment.at <= o.incident.at),
    )
    const at = incident?.at ?? outages[0]?.incident.at ?? now
    const recent = c.deployments.find(
      (r) =>
        r.deployment.environment === environment &&
        r.deployment.serviceId === id &&
        r.deployment.outcome !== 'Pipeline failed' &&
        r.deployment.at <= at &&
        at - r.deployment.at <= 3600000,
    )
    const symptoms = [
      ...signals.map((o) => (o.kind === 'workload' ? 'Replicas unavailable' : o.text)),
      ...outages.map((o) => o.title),
    ]
    const match = active ? matchRunbook(books, id, environment, symptoms) : undefined
    return { ...path, rows, signals, outages, cause, recent, match }
  })
  // A saved causal link wins. Independent evidence ranks leads, never certifies a cause.
  const rank = (p: (typeof upstream)[number]) =>
    (p.cause ? (p.id === root ? 100 : 3) : 0) +
    (p.outages.length ? 1 : 0) +
    new Set(p.signals.map((o) => o.source)).size * 2
  const leads = upstream
    .filter((p) => rank(p) > 0)
    .sort((a, b) => rank(b) - rank(a) || a.steps.length - b.steps.length)
  const suspect = leads[0] ?? upstream[0]
  const blast = paths(suspect.id, edges, true).slice(1)
  const checks = [...new Set(suspect.signals.map(check).filter((s): s is string => !!s))]
  const affected = new Set([suspect.id, ...blast.map((p) => p.id)])
  const routes = [
    ...new Set(
      observations
        .filter((o) => o.kind === 'route' && affected.has(o.service) && o.name)
        .map((o) => o.source + ' · ' + o.name),
    ),
  ]
  return {
    root,
    environment,
    active,
    upstream,
    leads,
    suspect,
    blast,
    signalsByService,
    checks,
    routes,
    byId: c.byId,
  }
}
