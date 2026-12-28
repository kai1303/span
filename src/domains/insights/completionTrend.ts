import { dateKey, moveDay } from '../../design-system/dates.ts'
import type { RecordItem } from '../../workspace.ts'
import { shortDay } from './activitySeries.ts'
import { dayCount, type InsightRange } from './view.ts'

export function completionTrend(range: InsightRange, groups: { key: string; current: RecordItem[] }[]) {
  return datedTrend(range, groups, (row) => dateKey(new Date(row.completedAt || row.updated)))
}

export function datedTrend(
  { from, to, days }: InsightRange,
  groups: { key: string; current: RecordItem[] }[],
  dayOf: (row: RecordItem) => string,
  compact = false,
) {
  const empty = Object.fromEntries(groups.map((g) => [g.key, 0]))

  const width = days <= 14 ? 1 : 7 * Math.ceil(days / (7 * 26))
  const format = compact || from.slice(0, 4) === to.slice(0, 4) ? shortDay : (d: string) => d
  const buckets = Array.from({ length: Math.ceil(days / width) }, (_, i) => {
    const start = moveDay(from, i * width)
    const end = moveDay(from, Math.min(days, (i + 1) * width) - 1)
    const label = start === end ? format(start) : format(start) + ' – ' + format(end)
    return { label, values: { ...empty }, rows: [] as RecordItem[] }
  })
  for (const group of groups)
    for (const task of group.current) {
      const date = dayOf(task)
      const bucket = buckets[Math.floor((dayCount(from, date) - 1) / width)]
      bucket.rows.push(task)
      bucket.values[group.key]++
    }
  return buckets
}
