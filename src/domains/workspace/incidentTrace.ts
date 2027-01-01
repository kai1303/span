import type { RecordItem } from '../../workspace.ts'
import { investigate } from '../operations/investigate.ts'
import { recoveryReview } from '../operations/incidentRecovery.ts'
import { serviceScope, type Topology } from '../operations/infrastructure.ts'
import type { Connection } from './knowledgeMap.ts'
import type { Model } from './knowledgeTrace.ts'

// Project the investigation onto existing graph edges. The highlighted path is
// transient evidence and never adds a "caused by" assertion to the graph.
export function incidentTrace(model: Model, items: RecordItem[], live: Topology, id: string, now: number) {
  const incident = model.entries.get(id)?.row
  if (!incident?.incident) return
  const report = investigate(items, incident, { ...live, claims: model.claims }, now)
  if (!report) return
  const { root, suspect, blast } = report
  const confirmed = suspect.cause && suspect.id === root ? suspect.cause : undefined
  const lead = !!confirmed || !!suspect.signals.length || suspect.id !== root
  const cloud = confirmed
    ? undefined
    : model.links.find(
        (l) =>
          l.from === suspect.id &&
          l.predicate === 'usesCloudResource' &&
          l.observation &&
          suspect.signals.includes(l.observation),
      )
  const resource = confirmed?.id ?? cloud?.to
  const affected = blast.map((p) => p.id)
  const ids = new Set([id, root, suspect.id])
  if (resource) ids.add(resource)
  for (const key of affected) ids.add(key)
  const links = new Set<Connection>()
  const edges = new Set(blast.flatMap((p) => p.steps.slice(-1).map((e) => JSON.stringify([e.from, e.to]))))
  for (const l of model.links) {
    if (
      (l.from === id && l.relation === 'affects' && l.to === root) ||
      (confirmed &&
        ((l.from === id && l.relation === 'causedBy' && l.to === confirmed.id) ||
          (l.from === confirmed.id && l.relation === 'deployedTo' && l.to === root))) ||
      l === cloud ||
      ((l.relation === 'dependsOn' || l.predicate === 'calls') && edges.has(JSON.stringify([l.from, l.to])))
    )
      links.add(l)
  }
  const colors = new Map([...ids].map((key) => [key, 'var(--warning)']))
  colors.set(id, 'var(--link)')
  if (lead && !confirmed) colors.set(suspect.id, 'var(--negative)')
  if (resource) colors.set(resource, 'var(--negative)')
  const descriptions = new Map(affected.map((key) => [key, 'Potential impact']))
  descriptions.set(id, incident.incident.severity + ' incident')
  descriptions.set(root, 'Affected service')
  if (lead && !confirmed) descriptions.set(suspect.id, 'Suspected root cause')
  if (confirmed) descriptions.set(confirmed.id, 'Recorded cause')
  if (cloud?.observation) descriptions.set(cloud.to, cloud.observation.text)
  const signals = new Map([...ids].map((key) => [key, report.signalsByService.get(key) ?? []]))
  if (cloud?.observation) signals.set(cloud.to, [cloud.observation])
  const labels = new Map([...ids].map((key) => [key, model.entries.get(key)?.label ?? '']))
  if (cloud?.observation?.name) labels.set(cloud.to, cloud.observation.name)
  return {
    active: report.active,
    recovery: recoveryReview(incident, report, serviceScope(live, root), now),
    routes: report.routes,
    samples: report.upstream.flatMap((p) =>
      p.rows.filter((r) => !r.unhealthy && (r.kind === 'trace' || r.kind === 'cloud')),
    ),
    environment: report.environment,
    linkAccent: { links, color: 'var(--negative)' },
    labels,
    signals,
    ids,
    links,
    colors,
    descriptions,
    incident,
    severity: incident.incident.severity,
    affected,
    blast,
    lead,
    suspect,
    confirmed,
    resource,
    root,
  }
}

export type IncidentTrace = NonNullable<ReturnType<typeof incidentTrace>>

// A cloud resource and its service share the same scoped evidence and recovery procedure.
export function causeForNode(trace: IncidentTrace | undefined, id?: string) {
  if (!id || !trace?.lead) return
  if (trace.confirmed) return trace.confirmed.id === id ? trace : undefined
  return trace.suspect.id === id || trace.resource === id ? trace : undefined
}

export function impactForNode(trace: IncidentTrace | undefined, id?: string) {
  if (!trace || !id || causeForNode(trace, id)) return
  const reported = trace.root === id
  const route = trace.blast.find((p) => p.id === id)
  if (!route && !reported) return
  // The blast traversal starts at the suspect. Read its edges in caller order.
  const steps = route ? [...route.steps].reverse() : []
  const path = [id, ...steps.map((edge) => edge.to)]
  if (trace.resource) path.push(trace.resource)
  return { trace, reported, path, steps, signals: trace.signals.get(id) ?? [] }
}

export type ServiceImpact = NonNullable<ReturnType<typeof impactForNode>>
