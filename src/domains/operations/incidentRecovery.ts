import type { RecordItem } from '../../workspace.ts'
import type { Topology, Observation } from './infrastructure.ts'
import { keyOf } from './infrastructureScope.ts'
import { investigate } from './investigate.ts'

type Report = NonNullable<ReturnType<typeof investigate>>
type Check = {
  id: string
  firstSeen: number
  lastFailure?: number
  resources: string[]
  alerts: string[]
  healthySince?: number
  sampleAt?: number
  status: 'Failing' | 'No evidence' | 'Incomplete' | 'Checking' | 'Verified'
}
export type IncidentHistory = {
  incident: string
  started: number
  root: string
  environment: string
  scope: string
  at: number
  services: Check[]
}

const resourceKey = (r: Observation) => JSON.stringify([r.source, r.kind, r.name])
const resourceKinds = new Set(['cloud', 'application', 'workload', 'route'])
const fresh = (at: number, now: number) => at <= now && now - at < 180_000

// A dependency is exposure, not a failure. Keep it on watch even when the lead
// changes or the edge disappears. Require positive traffic evidence for each check.
function checkService(
  id: string,
  before: Check | undefined,
  live: Topology,
  at: number,
  started: number,
  previousAt?: number,
): Check {
  const rows = live.observations.filter((r) => r.service === id && r.kind !== 'dependsOn')
  const failed = rows.filter((r) => r.unhealthy)
  const resources = new Set(before?.resources)
  for (const row of failed) if (resourceKinds.has(row.kind)) resources.add(resourceKey(row))
  const alerts = new Set(before?.alerts)
  for (const row of failed) if (row.kind === 'alert') alerts.add(row.source)
  const check: Check = {
    alerts: [...alerts],
    id,
    firstSeen: before?.firstSeen ?? at,
    lastFailure: failed.length ? at : before?.lastFailure,
    resources: [...resources],
    status: 'No evidence',
  }
  if (failed.length) return { ...check, status: 'Failing' }
  if (
    live.ambiguousGrafana.has(id) ||
    check.alerts.some((source) => !live.coverage.has(source)) ||
    live.missing.length ||
    rows.some((r) => r.kind === 'gap')
  )
    return { ...check, status: 'Incomplete' }
  if (!live.services.some((s) => s.id === id)) return check
  const sample = Math.max(
    ...rows.filter((r) => r.kind === 'trace' && r.healthy === true).map((r) => r.sampleAt ?? 0),
  )
  if (!fresh(sample, at) || sample <= (check.lastFailure ?? started)) return check
  check.sampleAt = sample
  for (const key of resources) {
    if (!rows.some((r) => resourceKey(r) === key && r.healthy === true)) return check
  }
  // A repeated read of the same collection never advances the check.
  check.healthySince = previousAt && fresh(previousAt, at) ? (before?.healthySince ?? at) : at
  check.status =
    at - check.healthySince >= 30_000 && sample > (before?.sampleAt ?? 0) ? 'Verified' : 'Checking'
  return check
}

function currentMembers(report: Report) {
  return new Set([report.root, report.suspect.id, ...report.blast.map((p) => p.id)])
}

// Called for each collection by the API worker. Store only operational identifiers,
// timestamps and check states. Scope changes cannot silently start an empty history.
export function trackIncidents(
  items: RecordItem[],
  live: Topology,
  now: number,
  previous: IncidentHistory[],
) {
  const next: IncidentHistory[] = []
  for (const item of items) {
    const event = item.incident
    if (!event || event.at > now || (event.resolvedAt ?? Infinity) <= now) continue
    const old = previous.find(
      (h) =>
        h.incident === item.id &&
        h.root === event.serviceId &&
        h.started === event.at &&
        h.environment === event.environment,
    )
    const candidates = (live.scopes ?? [live]).filter(
      (s) => s.environment === event.environment && s.services.some((r) => r.id === event.serviceId),
    )
    const scope = candidates.length === 1 ? candidates[0] : undefined
    const at = scope?.at
    if (
      !scope ||
      scope.status !== 'ready' ||
      !at ||
      at < event.at ||
      !fresh(at, now) ||
      (old && keyOf(scope) !== old.scope)
    ) {
      if (old)
        next.push({
          ...old,
          services: old.services.map((s) => ({ ...s, healthySince: undefined, status: 'Incomplete' })),
        })
      continue
    }
    if (old && at <= old.at) {
      next.push(old)
      continue
    }
    const report = investigate(items, item, { ...scope, claims: live.claims }, now)
    if (!report) {
      if (old) next.push(old)
      continue
    }
    const before = new Map(old?.services.map((s) => [s.id, s]))
    const ids = new Set([...before.keys(), ...currentMembers(report)])
    next.push({
      incident: item.id,
      started: event.at,
      root: report.root,
      environment: report.environment,
      scope: keyOf(scope),
      at,
      services: [...ids].map((id) => checkService(id, before.get(id), scope, at, event.at, old?.at)),
    })
  }
  return next
}

export function recoveryReview(item: RecordItem, report: Report, live: Topology, now: number) {
  if (!item.incident || !report.active) return
  const history = live.recovery?.find(
    (h) =>
      h.incident === item.id &&
      h.started === item.incident?.at &&
      h.root === report.root &&
      h.environment === report.environment,
  )
  // The shell clock ticks every 30 seconds. A just-received snapshot can be newer.
  const asOf = Math.max(now, live.evaluatedAt ?? now)
  const current =
    history &&
    live.status === 'ready' &&
    history.at === live.at &&
    live.environment === report.environment &&
    history.scope === keyOf(live) &&
    fresh(history.at, asOf)
  const saved = new Map(history?.services.map((s) => [s.id, s]))
  const ids = new Set([...saved.keys(), ...currentMembers(report)])
  const services = [...ids].map((id) => {
    const before = saved.get(id)
    const record = report.byId.get(id)
    // Recheck against client-side alerts and mapping changes without advancing the clock.
    let status: Check['status'] = 'Incomplete'
    if (report.signalsByService.has(id)) status = 'Failing'
    else if (record?.service && current && before) {
      // The API may have checked a different Grafana refresh from the open client.
      const checked = checkService(id, before, live, history.at, history.started, history.at)
      if (checked.status === 'Checking' && checked.sampleAt && fresh(checked.sampleAt, asOf))
        status = before.status
      else if (checked.status !== 'Checking') status = checked.status
    }
    return {
      id,
      name: record?.service ? record.title : 'Unavailable service',
      firstSeen: before?.firstSeen,
      lastFailure: before?.lastFailure,
      exposureOnly: id !== report.root && !before?.lastFailure && status !== 'Failing',
      status,
    }
  })
  const verified = services.filter((s) => s.status === 'Verified').length
  return { at: history?.at, services, verified, ready: !!current && verified === services.length }
}

export type RecoveryReview = NonNullable<ReturnType<typeof recoveryReview>>
