import { unresolved } from '../delivery/domain.ts'
import { roadmapAlignment } from './alignment.ts'
import { investment } from './investment.ts'
import { outlook, predictability } from './predictability.ts'
import { nextMoves } from './moveRules.ts'
import type { RecordItem } from '../../workspace.ts'
import { moveDay } from '../../design-system/dates.ts'
import { deliveryStats, isWork } from './performance.ts'
import { reportable } from './privacy.ts'
import { review, ownerNames } from './review.ts'
import { pulseTrends } from './team.ts'
import type { InsightRange } from './view.ts'

export const pulseName = (name: string) => (name === 'Workload' ? 'Sustainable pace' : name)
// Home needs only the delivery signals, without running portfolio and pulse reports.
export function homeMoves(items: RecordItem[], range: InsightRange, today: string) {
  const safe = reportable(items)
  const work = safe.filter(isWork)
  const stats = deliveryStats(work, range, today)
  const risks = safe.filter((r) => unresolved(r, safe))
  const allocation = investment(stats.done, stats.prior, safe)
  return nextMoves(
    stats,
    risks,
    allocation,
    roadmapAlignment(allocation, safe),
    range.to === today ? outlook(work, today) : undefined,
  )
}

export function overviewData(
  items: RecordItem[],
  range: InsightRange,
  today: string,
  project = '',
  owner = '',
) {
  const safe = reportable(items)
  const names = ownerNames(items)
  const allProjects = safe.filter((r) => r.kind === 'project' && r.status !== 'Canceled')
  const projectsById = new Map(allProjects.map((p) => [p.id, p.title]))
  const allWork = safe.filter(isWork)
  const current = review(items, today, range.days, range.to)
  const owners = [...new Set([...allWork, ...current.risks].map((r) => r.owner || ''))]
    .filter(Boolean)
    .map((id) => ({ id, title: names.get(id) ?? 'Unknown owner' }))
  const matches = (r: RecordItem) =>
    (!project || r.projectId === project) && (!owner || (r.owner || 'unassigned') === owner)
  const work = allWork.filter(matches)
  const stats = deliveryStats(work, range, today)
  const ids = new Set(work.filter((r) => stats.scope.has(r.id)).map((r) => r.projectId))
  const projects = stats.historical
    ? []
    : current.projects.filter(({ row }) => (!project || row.id === project) && (!owner || ids.has(row.id)))
  const metrics = current.metrics.filter(matches)
  const pulses = pulseTrends(items, range.to, range.days).filter((p) => p.count)
  const readings = pulses.flatMap((p) => p.rows)
  const changes: { title: string; detail: string; rows: RecordItem[] }[] = []
  const missed = stats.historical
    ? stats.deadlines.late
    : stats.overdue.filter((r) => r.target >= moveDay(range.from, -1))
  for (const id of new Set(missed.map((r) => r.projectId))) {
    const rows = missed.filter((r) => r.projectId === id)
    changes.push({
      title: projectsById.get(id) ?? 'No project',
      detail: rows.length + (stats.historical ? ' completed late' : ' newly overdue'),
      rows,
    })
  }
  const { rate, late } = stats.deadlines
  const priorRate = stats.previous.rate
  if (!stats.historical && rate != null && priorRate != null && rate < priorRate) {
    changes.push({ title: 'On-time delivery', detail: priorRate + '% → ' + rate + '%', rows: late })
  }
  for (const p of pulses) {
    if (p.delta != null && p.delta < 0)
      changes.push({
        title: 'Team · ' + pulseName(p.label),
        detail: p.delta + ' vs prior period',
        rows: p.rows,
      })
  }
  const allocation = investment(stats.done, stats.prior, safe)
  const alignment = roadmapAlignment(allocation, safe)
  const forecast = predictability(work, range, today)
  const moves = nextMoves(stats, current.risks.filter(matches), allocation, alignment, forecast.upcoming)
  return {
    ...stats,
    forecast,
    allocation,
    alignment,
    moves,
    projects,
    allProjects,
    owners,
    metrics,
    pulses,
    readings,
    changes,
  }
}
export type OverviewData = ReturnType<typeof overviewData>
