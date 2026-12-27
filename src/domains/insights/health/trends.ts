import type { RecordItem } from '../../../workspace.ts'
import { moveDay } from '../../../design-system/dates.ts'
import { dayCount } from '../view.ts'

// Anchor seven-day intervals to the selected start and weight every check-in equally.
export function weeklyRatings(rows: RecordItem[], from: string) {
  const buckets = new Map<number, { sum: number; count: number }>()
  for (const row of rows) {
    const index = Math.floor((dayCount(from, row.start) - 1) / 7)
    const bucket = buckets.get(index) ?? { sum: 0, count: 0 }
    bucket.sum += row.value!
    bucket.count++
    buckets.set(index, bucket)
  }
  return [...buckets]
    .sort(([a], [b]) => a - b)
    .map(([index, { sum, count }]) => ({ date: moveDay(from, 7 * index), value: sum / count }))
}
