import type { Observation, Topology } from '../operations/infrastructure.ts'
import type { knowledgeMap } from './knowledgeMap.ts'

// Topology includes operational evidence even when its ring sector is Operations.
export function infrastructureGraph(
  model: ReturnType<typeof knowledgeMap>,
  live: Topology,
  scoped: boolean,
  catalogOnly = false,
  now?: number,
) {
  const services = new Map(live.scopes?.flatMap((s) => s.services.map((row) => [row.id, s] as const)))
  const signals = new Map<string, Observation>()
  for (const scope of live.scopes ?? []) {
    for (const row of scope.observations) {
      if (row.unhealthy || (row.kind === 'workload' && !signals.has(row.service)))
        signals.set(row.service, row)
    }
  }
  for (const [id, resource] of model.infrastructure) {
    if (resource.observation) signals.set(id, resource.observation)
  }
  const alerts = new Map<string, string>()
  for (const [id, row] of signals) if (row.unhealthy && model.infrastructure.has(id)) alerts.set(id, row.text)
  const ids = new Set(model.infrastructure.keys())
  if (!scoped) {
    for (const e of model.all) {
      if (
        e.group === 'Infrastructure' ||
        ['alert', 'runbook', 'symptom', 'resolution'].includes(e.type) ||
        (catalogOnly && e.row?.service)
      )
        ids.add(e.id)
    }
  }
  if (now !== undefined) {
    for (const e of model.all) {
      const incident = e.row?.incident
      if (!incident || incident.at > now || (incident.resolvedAt ?? Infinity) <= now) continue
      if (catalogOnly || services.get(incident.serviceId)?.environment === incident.environment) {
        ids.add(e.id)
        ids.add(incident.serviceId)
      }
    }
  }
  for (const link of model.links) {
    // A scoped postmortem still needs its incident endpoint after resolution.
    if (link.predicate === 'reviewsIncident' && ids.has(link.from)) ids.add(link.to)
    if (link.predicate === 'incidentCause' && ids.has(link.to)) ids.add(link.from)
    if (link.predicate !== 'guidesRecovery') continue
    if (!scoped) ids.add(link.to)
    else if (
      services.has(link.to) &&
      model.recoveryEnvironments.get(link.from) === services.get(link.to)?.environment
    )
      ids.add(link.from)
  }
  return { ids, services, signals, alerts }
}
