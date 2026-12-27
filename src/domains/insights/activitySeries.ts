import { dateKey, moveDay, parseDay } from '../../design-system/dates.ts'
import type { RecordItem } from '../../workspace.ts'
import { dayCount } from './view.ts'
import { completedIn } from './activity.ts'

export const series = [
  { key: 'issue', label: 'Tasks' },
  { key: 'decision', label: 'Decisions' },
  { key: 'commitment', label: 'Commitments' },
]
export function shortDay(day: string) {
  return parseDay(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}
// Keep the number of bars bounded even for multi-year views.
export function bucketDays(days: number) {
  return days <= 56 ? 1 : 7 * Math.ceil(days / (56 * 7))
}
export function dailyActivity(items: RecordItem[], today: string, days: number) {
  const from = moveDay(today, 1 - days)
  const width = bucketDays(days)
  const format = from.slice(0, 4) === today.slice(0, 4) ? shortDay : (d: string) => d
  const counts = new Map<number, Record<string, number>>()
  for (const item of completedIn(items, from, today)) {
    if (!series.some((s) => s.key === item.kind)) continue
    const date = dateKey(new Date(item.completedAt || item.updated))
    const bucket = Math.floor((dayCount(from, date) - 1) / width)
    const values = counts.get(bucket) ?? {}
    values[item.kind] = (values[item.kind] ?? 0) + 1
    counts.set(bucket, values)
  }
  return Array.from({ length: Math.ceil(days / width) }, (_, i) => {
    const day = moveDay(from, i * width)
    const end = moveDay(from, Math.min(days, (i + 1) * width) - 1)
    const label = day === end ? format(day) : format(day) + ' – ' + format(end)
    return { label, values: counts.get(i) ?? {} }
  })
}
