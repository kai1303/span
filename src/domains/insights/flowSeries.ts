import { dateKey, moveDay } from '../../design-system/dates.ts'
import type { FourStagePath } from '../../design-system/home/sankey.ts'
import { shortDay } from './activitySeries.ts'
import { dayCount, type InsightRange } from './view.ts'
import { middle } from './flowData.ts'
import { type Journey, hour } from './flowTypes.ts'

export const phases = [
  { key: 'before', label: 'Before request', color: 'var(--muted)' },
  { key: 'pickup', label: 'Pickup', color: 'var(--warning)' },
  { key: 'review', label: 'Review', color: 'var(--link)' },
  { key: 'merge', label: 'Merge', color: 'var(--accent-icon)' },
  { key: 'deploy', label: 'Deployment', color: 'var(--positive)' },
] as const
export function cycleBars(merged: Journey[], range: InsightRange, production: boolean) {
  const { from, days, to } = range
  const width = days <= 14 ? 1 : Math.ceil(days / 84) * 7
  const format = from.slice(0, 4) === to.slice(0, 4) ? shortDay : (s: string) => s
  const bars = Array.from({ length: Math.ceil(days / width) }, (_, i) => {
    const start = moveDay(from, i * width)
    const end = moveDay(from, Math.min(days, (i + 1) * width) - 1)
    return {
      label: format(start) + (end === start ? '' : ' – ' + format(end)),
      values: {} as Record<string, number>,
      rows: [] as Journey[],
    }
  })
  for (const j of merged) {
    if (
      j.pr.partial ||
      j.pickup == null ||
      j.review == null ||
      j.merge == null ||
      (production && j.deploy == null)
    )
      continue
    const day = dateKey(new Date(j.pr.merged! * 1000))
    const b = bars[Math.floor((dayCount(from, day) - 1) / width)]
    b.rows.push(j)
  }
  const series = phases.slice(0, production ? 5 : 4)
  for (const b of bars)
    for (const j of b.rows)
      for (const { key } of series) {
        const time = key === 'before' ? (j.pr.requested! - j.pr.created) * 1000 : j[key]!
        b.values[key] = (b.values[key] ?? 0) + time / (hour * b.rows.length)
      }
  const count = bars.reduce((n, b) => n + b.rows.length, 0)
  const values = Object.fromEntries(
    series.map(({ key }) => [
      key,
      count ? bars.reduce((sum, b) => sum + (b.values[key] ?? 0) * b.rows.length, 0) / count : 0,
    ]),
  )
  return { bars, series, count, summary: { label: 'Mean', values } }
}

export function reviewGrid(merged: Journey[], byTeam: boolean) {
  const grid = new Map<string, Journey[][]>()
  for (const j of merged) {
    if (j.pickup == null) continue
    const name = byTeam ? (j.team ?? 'Unmapped') : j.pr.repo
    const days = grid.get(name) ?? Array.from({ length: 7 }, (): Journey[] => [])
    days[(new Date(j.pr.requested! * 1000).getDay() + 6) % 7].push(j)
    grid.set(name, days)
  }
  return [...grid]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, days]) => ({ name, days: days.map((rows) => ({ rows, value: middle(rows, 'pickup') })) }))
}

export function journeyPaths(rows: Journey[]): FourStagePath[] {
  return rows.map((j) => {
    const status = j.pr.merged == null ? 'Open' : j.release ? 'Production' : 'No release link'
    const review = j.pr.partial
      ? 'Incomplete'
      : j.pr.changes
        ? 'Changes requested'
        : j.pr.first
          ? 'Reviewed'
          : 'No review seen'
    const result = j.pr.approved
      ? j.pr.changes
        ? 'Approved after changes'
        : 'Approved'
      : j.pr.partial
        ? 'Unknown'
        : 'No approval seen'
    const blocked = j.tasks.some(
      (t) => t.row.status !== 'Completed' && t.row.labels?.some((s) => s.trim().toLowerCase() === 'blocked'),
    )
    const timing =
      j.pr.merged != null
        ? 'Merged'
        : blocked
          ? 'Blocked'
          : j.pending != null && j.pending >= 24 * hour
            ? 'Waiting ≥24h'
            : 'Review queue'
    return {
      id: j.id,
      steps: [
        { id: review, label: review, color: j.pr.changes ? 'var(--warning)' : undefined },
        { id: result, label: result },
        { id: timing, label: timing },
        { id: status, label: status, color: j.release ? 'var(--positive)' : 'var(--muted)' },
      ],
    }
  })
}
