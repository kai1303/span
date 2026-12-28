import { dateKey } from '../../design-system/dates.ts'
import type { RecordItem } from '../../workspace.ts'
import { dayCount, insightView } from '../insights/view.ts'
import { failure, type Catalog, type Release } from './catalog.ts'
import { environments } from './domain.ts'
import { releaseForService } from './service.ts'

export function deploymentPreset(query: string | undefined, items: RecordItem[], now: number) {
  const params = new URLSearchParams(query)
  const service = items.find((r) => r.service && r.id === params.get('service'))
  const environment = environments.find((e) => e === params.get('environment'))
  return releaseForService(service, environment ?? 'Production', now)
}

export function deploymentPeriod(query: string, today: string, c: Catalog) {
  const range = insightView('metrics', query, today)
  const all = new URLSearchParams(query).get('days') === 'all'
  const first = c.deployments.at(-1)?.deployment.at
  const from = all ? dateKey(new Date(Math.min(first ?? c.now, c.now))) : range.from
  const to = all ? today : range.to
  const days = dayCount(from, to)
  const start = +new Date(from + 'T00:00')
  const end = +new Date(to + 'T23:59:59.999')
  return {
    days,
    from,
    to,
    all,
    label: all ? 'All dates' : range.custom ? 'Custom' : days + ' days',
    includes: (at: number) => all || (at >= start && at <= end),
  }
}

// Count releases once, even if several incidents were attributed to the same change.
export function releaseSummary(rows: RecordItem[], c: Catalog, days: number, environment = '') {
  const releases = rows.filter(
    (r): r is Release =>
      !!r.deployment &&
      r.deployment.environment === (environment || 'Production') &&
      r.deployment.at <= c.now &&
      r.deployment.outcome !== 'Pipeline failed',
  )
  const failures = releases.map((r) => failure(r, c)).filter((f) => f.failed)
  return {
    releases: releases.length,
    frequency: (releases.length * 7) / days,
    failures: failures.length,
    rollbacks: releases.filter((r) => r.deployment.outcome === 'Rolled back').length,
    unresolved: failures.filter((f) => f.restored == null).length,
  }
}

export function operationsPath(
  page: 'deployments' | 'metrics',
  query: string,
  patch: Record<string, string> = {},
) {
  const params = new URLSearchParams(query)
  for (const [key, value] of Object.entries(patch)) {
    if (value) params.set(key, value)
    else params.delete(key)
  }
  if (page === 'metrics') params.set('view', 'dora')
  else params.delete('view')
  return page + (params.size ? '?' + params : '')
}
