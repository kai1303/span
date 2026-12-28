import type { RecordItem } from '../../workspace.ts'
import type { RibbonPath } from '../../design-system/home/sankey.ts'
import type { Catalog, Outage, Release } from '../operations/catalog.ts'
import { ref, type RepoPull } from './flowTypes.ts'
import { releaseMatcher } from './releaseLink.ts'

export function incidentOrigins(ops: Catalog, incidents: Outage[], pulls: RepoPull[], now: number) {
  const match = releaseMatcher(pulls)
  const tasks = new Map<string, RecordItem[]>()
  const followUps = new Map<string, RecordItem[]>()
  const fixes = new Map<string, Release[]>()
  function add<T>(map: Map<string, T[]>, id: string, row: T) {
    const list = map.get(id) ?? []
    list.push(row)
    map.set(id, list)
  }
  for (const row of ops.byId.values()) {
    if (row.status === 'Canceled' || row.kind !== 'issue') continue
    if (row.sourceId) add(followUps, row.sourceId, row)
    for (const label of new Set(row.labels?.map((s) => s.trim().toLowerCase()))) {
      if (label.includes('#')) add(tasks, label, row)
    }
  }
  const releases = new Map<string, Release>()
  for (const row of ops.deployments) {
    const d = row.deployment
    if (
      row.kind !== 'deployment' ||
      row.status === 'Canceled' ||
      d.environment !== 'Production' ||
      d.outcome === 'Pipeline failed' ||
      d.at > now
    )
      continue
    releases.set(row.id, row)
    if (d.fixes) add(fixes, d.fixes, row)
  }
  return incidents
    .filter(({ incident }) => incident.environment === 'Production' && incident.at <= now)
    .map((row) => {
      const event = row.incident
      const service = ops.byId.get(event.serviceId)
      const candidate = event.causedBy ? releases.get(event.causedBy) : undefined
      const cause =
        candidate && candidate.deployment.serviceId === event.serviceId && candidate.deployment.at <= event.at
          ? candidate
          : undefined
      const { pull, gap } = cause
        ? match(cause.deployment, service?.status !== 'Canceled' ? service?.service?.repository : undefined)
        : {
            pull: undefined,
            gap: event.causedBy
              ? 'Linked deployment unavailable or inconsistent'
              : 'No deployment linked to this incident',
          }
      const linked = pull
        ? (tasks.get(ref(pull).toLowerCase()) ?? []).filter((t) => t.sourceId !== row.id)
        : []
      const follow = followUps.get(row.id) ?? []
      const patches = (fixes.get(row.id) ?? []).filter(
        (r) =>
          r.deployment.serviceId === event.serviceId && r.deployment.at >= event.at && r.id !== cause?.id,
      )
      const resolved = event.resolvedAt != null && event.resolvedAt >= event.at && event.resolvedAt <= now
      const state = !resolved
        ? 'Open'
        : cause?.deployment.outcome === 'Rolled back'
          ? 'Resolved · rollback'
          : patches.length
            ? 'Resolved · fix linked'
            : 'Resolved'
      const depth = !cause
        ? 'No release link'
        : !pull
          ? 'Deployment'
          : !linked.length
            ? 'Pull request'
            : 'Linked task'
      return {
        row,
        service: service?.title ?? 'Unavailable service',
        cause,
        pull,
        linked,
        follow,
        patches,
        depth,
        state,
        gap: gap ?? (!linked.length ? 'No task with this PR reference' : undefined),
        elapsed: resolved ? event.resolvedAt! - event.at : undefined,
      }
    })
}

export type Origin = ReturnType<typeof incidentOrigins>[number]

export function originPaths(rows: Origin[]): RibbonPath[] {
  return rows.map(({ row, service, depth, state }) => ({
    id: row.id,
    steps: [
      { id: row.incident.serviceId, label: service },
      {
        id: depth,
        label: depth,
        color:
          depth === 'Linked task'
            ? 'var(--positive)'
            : depth === 'No release link'
              ? 'var(--muted)'
              : 'var(--link)',
      },
      { id: state, label: state, color: state === 'Open' ? 'var(--warning)' : 'var(--positive)' },
    ],
  }))
}
