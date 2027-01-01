import type { RecordItem } from '../../workspace.ts'
import { investigate } from '../operations/investigate.ts'
import { topology, type Topology } from '../operations/infrastructure.ts'
import { developmentTrace } from './developmentTrace.ts'
import type { Model } from './knowledgeTrace.ts'
import type { Connection } from './knowledgeMap.ts'

// Keep direct dependencies alongside the lifecycle, which can span several domains.
// Never cross a shared project, owner or repository to discover another service.
export function issueLinks(model: Model, issue: RecordItem) {
  const direct = model.links.filter((edge) => {
    if (!edge.relation || (edge.from !== issue.id && edge.to !== issue.id)) return false
    const other = model.entries.get(edge.from === issue.id ? edge.to : edge.from)
    return other && !other.claim && !other.source
  })
  const upstream = new Set<Connection>()
  const visited = new Set([issue.id])
  let frontier = visited
  for (let depth = 0; depth < 3 && frontier.size; depth++) {
    const next = new Set<string>()
    for (const edge of depth ? model.links : direct) {
      if (
        !frontier.has(edge.from) ||
        !edge.relation ||
        !['sourcedFrom', 'dependsOn', 'blockedBy'].includes(edge.relation)
      )
        continue
      const target = model.entries.get(edge.to)?.row
      if (!target || visited.has(edge.to)) continue
      upstream.add(edge)
      if (target.kind === 'issue' || target.kind === 'risk') next.add(edge.to)
    }
    for (const id of next) visited.add(id)
    frontier = next
  }
  const lifecycle = developmentTrace(
    model,
    model.entries.get(issue.id)!,
    'deployments pull requests tests defects',
  )
  return new Set([...upstream, ...(lifecycle ?? []), ...direct])
}

// Similar titles are leads only. They never create graph edges or authorize telemetry lookups.
export function similarCases(model: Model, issue: RecordItem, now: number) {
  const terms = (title: string) => new Set(title.toLowerCase().match(/[\p{L}\d]{4,}/gu))
  const words = terms(issue.title)
  if (words.size < 2) return []
  return model.all
    .flatMap(({ row }) => {
      if (!row || row.id === issue.id) return []
      if (
        !(row.kind === 'issue' && row.status === 'Completed') &&
        !(row.incident?.resolvedAt && row.incident.resolvedAt <= now)
      )
        return []
      const matches = [...terms(row.title)].filter((word) => words.has(word))
      return matches.length < 2 ? [] : [{ row, score: matches.length }]
    })
    .sort((a, b) => b.score - a.score || b.row.updated - a.row.updated)
    .slice(0, 3)
    .map(({ row }) => row)
}

function currentScope(live: Topology | undefined, id: string, environment: string | undefined, now: number) {
  const matches = (live?.scopes ?? (live ? [live] : [])).filter(
    (scope) =>
      scope.status === 'ready' &&
      scope.at !== undefined &&
      now - scope.at < 180000 &&
      scope.at <= now + 5000 &&
      (!environment || scope.environment === environment) &&
      scope.services.some((service) => service.id === id),
  )
  return matches.length === 1 ? matches[0] : undefined
}

// Expand only endpoints on the bounded path or explicitly selected by the user.
// A mention supplies a search scope without asserting any relationship.
export function issueOperations(
  model: Model,
  links: Connection[],
  selected: RecordItem[],
  items: RecordItem[],
  live: Topology | undefined,
  now: number,
) {
  const targets = new Map<string, RecordItem>()
  const linked = new Set(links.flatMap((edge) => [edge.from, edge.to]))
  for (const id of new Set([...selected.map((r) => r.id), ...linked])) {
    const row = model.entries.get(id)?.row
    if (!row || row.status === 'Canceled') continue
    const event = row.incident ?? row.deployment
    if (event && event.at > now) continue
    const root = event?.serviceId ?? (row.service && id)
    if (!root) continue
    const existing = targets.get(root)
    if (!existing || (row.incident && !existing.incident) || (row.deployment && existing.service))
      targets.set(root, row)
  }
  const operations = []
  let partial = targets.size > 2
  for (const [id, row] of [...targets].slice(0, 2)) {
    const service = model.entries.get(id)?.row
    if (!service?.service) continue
    const environment = row.incident?.environment ?? row.deployment?.environment
    const scope = currentScope(live, id, environment, now)
    const snapshot = scope ?? topology(items, { status: 'disabled' }, undefined, now)
    const report = investigate(
      items,
      row.incident ? row : service,
      { ...snapshot, claims: model.claims },
      now,
      environment,
    )
    if (!report) continue
    const { suspect, blast, checks, leads, active } = report
    const name = (key: string) => report.byId.get(key)?.title.slice(0, 70)
    const lead = leads.length ? suspect : undefined
    const observation = {
      basis: linked.has(row.id) ? 'Graph' : 'Mention',
      incident: row.incident && { title: name(row.id), href: '#/incidents/' + row.id },
      service: name(id),
      href: '#/services/' + id,
      environment: report.environment,
      telemetry: !active
        ? 'Historical incident'
        : scope
          ? { at: scope.at, namespace: scope.namespace, cluster: scope.context }
          : 'Unavailable',
      lead: lead && name(lead.id),
      leadHref: lead && '#/services/' + lead.id,
      dependencies: lead?.steps
        .slice(0, 3)
        .map((s) => ({ from: name(s.from), to: name(s.to), sources: s.sources.slice(0, 2) })),
      signals: lead?.signals.slice(0, 3).map((s) => ({
        service: name(s.service),
        href: '#/services/' + s.service,
        source: s.source,
        observation: s.text.slice(0, 120),
      })),
      incidents: lead?.outages.slice(0, 2).map((r) => ({
        title: name(r.id),
        at: r.incident.at,
        href: '#/incidents/' + r.id,
        recordedDeploymentCause:
          r.incident.causedBy === lead.cause?.id && lead.cause ? name(lead.cause.id) : undefined,
      })),
      potentialDependents: blast.slice(0, 3).map((p) => name(p.id)),
      checks: checks.slice(0, 2),
      runbookTitle: lead?.match?.book.title.slice(0, 120),
      runbook: lead?.match?.book && '#/documents/' + lead.match.book.id,
    }
    partial ||=
      suspect.steps.length > 3 ||
      suspect.signals.length > 3 ||
      suspect.outages.length > 2 ||
      blast.length > 3 ||
      leads.length > 1 ||
      checks.length > 2 ||
      !!scope?.missing.length
    // Drop optional context first. Keep attribution even when labels are long.
    const remaining = 2100 - JSON.stringify(operations).length - 1
    const oversized = () => JSON.stringify(observation).length > remaining
    if (oversized()) {
      partial = true
      observation.potentialDependents.length = 0
      observation.checks.length = 0
      while (oversized() && observation.dependencies?.length) observation.dependencies.pop()
      while (oversized() && (observation.signals?.length ?? 0) > 1) observation.signals?.pop()
      if (oversized()) break
    }
    operations.push(observation)
  }
  return { operations, partial }
}
