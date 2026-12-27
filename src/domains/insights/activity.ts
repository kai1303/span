import type { RecordItem } from '../../workspace.ts'
import { dateKey, moveDay } from '../../design-system/dates.ts'

const live = (i: RecordItem) => i.status !== 'Canceled'
export function completedIn(items: RecordItem[], from: string, through: string) {
  return items.filter((r) => {
    if (r.status !== 'Completed' || !(r.completedAt || r.updated)) return false
    const d = dateKey(new Date(r.completedAt || r.updated))
    return d >= from && d <= through
  })
}

export function telemetry(items: RecordItem[], today: string, days = 7) {
  const current = completedIn(items, moveDay(today, 1 - days), today)
  const prior = completedIn(items, moveDay(today, 1 - days * 2), moveDay(today, -days))
  const kinds = [
    ['issue', 'Tasks completed'],
    ['decision', 'Decisions closed'],
    ['commitment', 'Commitments completed'],
  ] as const
  return kinds.map(([kind, label]) => ({
    id: kind,
    label,
    value: current.filter((i) => i.kind === kind).length,
    previous: prior.filter((i) => i.kind === kind).length,
  }))
}

export function teamHealth(items: RecordItem[], today: string, days = 30) {
  const from = moveDay(today, 1 - days)
  const rows = items.filter(
    (i) => i.kind === 'pulse' && live(i) && i.start >= from && i.start <= today && Number.isFinite(i.value),
  )
  return ['Morale', 'Workload', 'Clarity'].map((label) => {
    const readings = rows.filter((i) => (i.category || 'Morale') === label)
    const mean = readings.length ? readings.reduce((s, r) => s + r.value!, 0) / readings.length : undefined
    return { label, mean, count: readings.length }
  })
}
