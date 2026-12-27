import type { RecordItem } from '../../workspace.ts'
import { dateKey, moveDay } from '../../design-system/dates.ts'
import { dayCount, type InsightRange } from './view.ts'
import { completedIn } from './activity.ts'
import { dailyActivity, series, bucketDays } from './activitySeries.ts'

export const isWork = (r: RecordItem) => series.some((s) => s.key === r.kind) && r.status !== 'Canceled'

export function deadlines(done: RecordItem[]) {
  const dated = done.filter((r) => r.target && r.completedAt)
  const onTime = dated.filter((r) => dateKey(new Date(r.completedAt!)) <= r.target)
  const late = dated.filter((r) => dateKey(new Date(r.completedAt!)) > r.target)
  const unknown = done.filter((r) => !r.target || !r.completedAt)
  const rate = dated.length ? Math.round((100 * onTime.length) / dated.length) : undefined
  return { dated, onTime, late, unknown, rate }
}

export function deliveryStats(work: RecordItem[], range: InsightRange, today: string) {
  const { from, to, days } = range
  const historical = to < today
  const done = completedIn(work, from, to)
  const prior = completedIn(work, moveDay(from, -days), moveDay(from, -1))
  const open = historical ? [] : work.filter((r) => r.status !== 'Completed')
  const overdue = open
    .filter((r) => r.target && r.target < today)
    .sort((a, b) => a.target.localeCompare(b.target))
  const ages = [
    { label: '1–7 days', min: 1, max: 7 },
    { label: '8–14 days', min: 8, max: 14 },
    { label: '15+ days', min: 15, max: Infinity },
  ].map(({ label, min, max }) => ({
    label,
    rows: overdue.filter((r) => {
      const age = dayCount(r.target, today) - 1
      return age >= min && age <= max
    }),
  }))
  const bars = dailyActivity(done, to, days)
  const width = bucketDays(days)
  const grouped = bars.map((): RecordItem[] => [])
  for (const row of done) {
    const date = dateKey(new Date(row.completedAt || row.updated))
    grouped[Math.floor((dayCount(from, date) - 1) / width)].push(row)
  }
  const buckets = grouped.map((rows, index) => {
    const start = moveDay(from, index * width)
    const decisions = rows.filter(
      (r) => r.kind === 'decision' && r.start && r.completedAt && r.start <= dateKey(new Date(r.completedAt)),
    )
    const elapsed = decisions.reduce(
      (sum, r) => sum + dayCount(r.start, dateKey(new Date(r.completedAt!))) - 1,
      0,
    )
    return { date: start, value: rows.length, rows, rate: deadlines(rows).rate, decisions, elapsed }
  })
  const decisions = buckets.flatMap((b) => b.decisions)
  const turnaround = decisions.length
    ? buckets.reduce((n, b) => n + b.elapsed, 0) / decisions.length
    : undefined
  return {
    historical,
    done,
    prior,
    overdue,
    ages,
    bars,
    buckets,
    decisions,
    turnaround,
    deadlines: deadlines(done),
    previous: deadlines(prior),
    scope: new Set([...open, ...done].map((r) => r.id)),
  }
}
