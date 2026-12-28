import type { RepoPull } from '../insights/flowTypes.ts'
import type { RecordItem } from '../../workspace.ts'
import { failure, type Catalog, type Release } from './catalog.ts'
import { duration } from './domain.ts'

type Step = {
  at: number
  kind: 'merge' | 'commit' | 'release' | 'incident' | 'fix' | 'restore'
  label: string
  note?: string
  record?: RecordItem
}

export function releaseTimeline(row: Release, c: Catalog, pull?: RepoPull) {
  const d = row.deployment
  const steps: Step[] = []
  if (d.committedAt != null && d.committedAt <= c.now)
    steps.push({ at: d.committedAt, kind: 'commit', label: 'Committed', note: d.revision })
  if (pull?.merged != null) steps.push({ at: pull.merged * 1000, kind: 'merge', label: 'PR merged' })
  const attempted = d.outcome === 'Pipeline failed'
  const upcoming = d.at > c.now
  const target = !attempted && d.fixes ? c.byId.get(d.fixes) : undefined
  if (target?.incident && target.incident.at <= c.now)
    steps.push({ at: target.incident.at, kind: 'incident', label: 'Incident to remediate', record: target })
  steps.push({
    at: d.at,
    kind: 'release',
    label: upcoming ? 'Upcoming deployment' : attempted ? 'Pipeline failed' : 'Deployed to ' + d.environment,
    note:
      !attempted && !upcoming && d.committedAt != null
        ? duration(d.at - d.committedAt) + ' lead time'
        : undefined,
  })
  if (!attempted && !upcoming) {
    const { linked, restored } = failure(row, c)
    const causes = new Set(linked.map((r) => r.id))
    for (const incident of linked) {
      steps.push({
        at: incident.incident.at,
        kind: 'incident',
        label: incident.incident.severity + ' incident',
        record: incident,
      })
      const end = incident.incident.resolvedAt
      if (end != null && end <= c.now && (end !== restored || linked.length > 1))
        steps.push({ at: end, kind: 'restore', label: 'Incident resolved', record: incident })
    }
    for (const patch of c.deployments) {
      const fix = patch.deployment
      if (fix.fixes && causes.has(fix.fixes) && fix.at <= c.now && fix.outcome !== 'Pipeline failed')
        steps.push({ at: fix.at, kind: 'fix', label: 'Remediation deployed', record: patch })
    }
    if (restored != null)
      steps.push({
        at: restored,
        kind: 'restore',
        label: 'Service restored',
        note: duration(restored - d.at) + ' recovery time',
      })
    const resolved = target?.incident?.resolvedAt
    if (resolved != null && resolved >= d.at && resolved <= c.now)
      steps.push({ at: resolved, kind: 'restore', label: 'Incident resolved', record: target })
  }
  return steps.sort((a, b) => a.at - b.at)
}
