import type { RecordItem } from '../../../workspace.ts'
import { objectiveProgress } from '../domain.ts'
import { results, expectedProgress } from '../objectives/model.ts'

// Report only observed changes. A key result has no known value before its first reading.
export function progressSeries(item: RecordItem, today: string) {
  const keys = results(item)
  const dates = new Set(
    keys.flatMap((key) => (key.history ?? []).map((p) => p.date).filter((date) => date <= today)),
  )
  dates.add(today)
  const readings = keys.map((key) => new Map(key.history?.map((p) => [p.date, p.value])))
  const last = keys.map(() => undefined as number | undefined)
  const points = [...dates].sort().flatMap((date) => {
    const rows = keys.map((key, i) => {
      last[i] = readings[i].get(date) ?? last[i]
      return { ...key, value: date === today ? key.value : last[i] }
    })
    const value = objectiveProgress({ ...rows[0], keyResults: rows.slice(1) })
    return value == null ? [] : [{ date, value }]
  })
  const guide =
    item.start && item.target && item.start < item.target
      ? [...new Set([item.start, today, item.target])]
          .sort()
          .map((date) => ({ date, value: expectedProgress(item, date)! }))
      : []
  return { points, guide }
}
