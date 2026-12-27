import type { RecordItem } from '../../workspace.ts'
import { moveDay } from '../../design-system/dates.ts'
import { deliveryStats, isWork } from './performance.ts'
import { reportable } from './privacy.ts'
import { review, ownerNames } from './review.ts'
import { pulseTrends } from './team.ts'
import type { InsightRange } from './view.ts'

export const pulseName = (name: string) => (name === 'Workload' ? 'Sustainable pace' : name)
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
  const owners = [...new Set(allWork.map((r) => r.owner || ''))]
    .filter(Boolean)
    .map((id) => ({ id, title: names.get(id) ?? 'Unknown owner' }))
  const matches = (r: RecordItem) =>
    (!project || r.projectId === project) && (!owner || (r.owner || 'unassigned') === owner)
  const work = allWork.filter(matches)
  const stats = deliveryStats(work, range, today)
  const ids = new Set(work.filter((r) => stats.scope.has(r.id)).map((r) => r.projectId))
  const current = review(items, today, range.days, range.to)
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
  return { ...stats, projects, allProjects, owners, metrics, pulses, readings, changes }
}
export type OverviewData = ReturnType<typeof overviewData>
