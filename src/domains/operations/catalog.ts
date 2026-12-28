import type { RecordItem } from '../../workspace.ts'
import { eventTime, serviceId, type Service, type Deployment, type Incident } from './domain.ts'
export type Registered = RecordItem & { service: Service }
export type Release = RecordItem & { deployment: Deployment }
export type Outage = RecordItem & { incident: Incident }

export function catalog(items: RecordItem[], now: number) {
  const byId = new Map(items.map((row) => [row.id, row]))
  const services = items
    .filter((r): r is Registered => !!r.service)
    .sort((a, b) => a.title.localeCompare(b.title))
  const teams = [...new Set(services.map((r) => r.service.teamName.trim()))].sort()
  const newest = (a: RecordItem, b: RecordItem) => eventTime(b) - eventTime(a)
  const deployments = items.filter((r): r is Release => !!r.deployment).sort(newest)
  const incidents = items
    .filter((r): r is Outage => !!r.incident)
    .sort((a, b) => Number(!!a.incident.resolvedAt) - Number(!!b.incident.resolvedAt) || newest(a, b))
  const byCause = new Map<string, Outage[]>()
  const open = new Map<string, Outage[]>()
  const latest = new Map<string, Release>()
  function append(map: Map<string, Outage[]>, id: string, r: Outage) {
    const list = map.get(id) ?? []
    list.push(r)
    map.set(id, list)
  }
  for (const r of incidents) {
    const i = r.incident
    if (i.at > now) continue
    if (i.causedBy) append(byCause, i.causedBy, r)
    if ((i.resolvedAt ?? Infinity) > now && i.environment === 'Production') append(open, i.serviceId, r)
  }
  for (const r of deployments) {
    const d = r.deployment
    if (
      d.at <= now &&
      d.environment === 'Production' &&
      d.outcome !== 'Pipeline failed' &&
      !latest.has(d.serviceId)
    )
      latest.set(d.serviceId, r)
  }
  function team(r: RecordItem) {
    return byId.get(serviceId(r))?.service?.teamName.trim()
  }
  function name(id?: string) {
    return id ? byId.get(id)?.title : undefined
  }
  return { now, services, teams, deployments, incidents, byCause, byId, open, latest, team, name }
}
export type Catalog = ReturnType<typeof catalog>
export function failure(r: Release, c: Catalog) {
  const d = r.deployment
  const linked = c.byCause.get(r.id) ?? []
  const failed = d.outcome === 'Intervention required' || d.outcome === 'Rolled back' || linked.length > 0
  const resolved =
    linked.length > 0 && linked.every((i) => (i.incident.resolvedAt ?? Infinity) <= c.now)
      ? Math.max(...linked.map((i) => i.incident.resolvedAt!))
      : undefined
  const restored = d.recoveredAt != null && d.recoveredAt <= c.now ? d.recoveredAt : resolved
  return { failed, restored, linked }
}
export function state(row: RecordItem, c: Catalog) {
  if (eventTime(row) > c.now) return 'Upcoming'
  if (row.service) {
    if (c.open.has(row.id)) return 'Incident open'
    const last = c.latest.get(row.id)
    if (!last) return 'No production releases'
    if (
      last.deployment.outcome === 'Intervention required' &&
      (last.deployment.recoveredAt ?? Infinity) > c.now &&
      !c.byCause.has(last.id)
    )
      return 'Needs attention'
    return 'No open incidents'
  }
  if (row.incident) return (row.incident.resolvedAt ?? Infinity) <= c.now ? 'Resolved' : 'Open'
  if (row.deployment?.outcome === 'Deployed' && c.byCause.has(row.id)) return 'Linked failure'
  return row.deployment?.outcome ?? row.status
}
