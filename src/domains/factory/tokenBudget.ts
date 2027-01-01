import { moveDay, parseDay } from '../../design-system/dates.ts'
import type { dailyMetrics } from './dailyMetrics.ts'
import { roles } from './metrics.ts'
import { stages } from './model.ts'

const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })

// Use the same visit dates and coverage rules as the daily usage trend.
// Stage totals are cumulative, including work on sessions opened before the window.
type Source = ReturnType<typeof dailyMetrics>
export function tokenBudget(current: Source, prior: Source, days: number) {
  const byDay = new Map(current.calendar.map((d) => [d.date, d]))
  const totals = stages.map(() => 0)
  let partial = current.unplaced
  const points = Array.from({ length: days }, (_, i) => {
    const key = moveDay(current.startDate, i)
    const day = byDay.get(key)
    partial ||= !!day?.partial
    for (const entry of day?.entries ?? []) {
      roles.forEach((role, j) => {
        totals[j] += entry.tokensByStage?.[role] ?? 0
      })
    }
    return {
      label: date.format(parseDay(key)),
      values: totals.slice(),
      partial,
      daily: day?.value ?? null,
      dailyPartial: current.unplaced || !!day?.partial,
    }
  })
  return {
    points,
    measured: current.value != null,
    baseline: prior.unplaced || prior.partial ? null : prior.value,
  }
}

// Resample complete calendar days with replacement. The same draws keep all
// three scenarios comparable. This is a simulated range, not a guarantee.
function forecastRange(daily: number[], days: number, pace: number) {
  let seed = 173
  const totals = Array<number>(400).fill(0)
  return Array.from({ length: days }, () => {
    for (let i = 0; i < totals.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      totals[i] += daily[Math.floor((seed / 4294967296) * daily.length)]
    }
    const ranked = [...totals].sort((a, b) => a - b)
    return { low: Math.round((ranked[39] * pace) / 100), high: Math.round((ranked[359] * pace) / 100) }
  })
}

// Project a fresh window of the same length. A day without visits is idle, while
// an unplaced or incomplete receipt makes the measured baseline unreliable.
export function tokenForecast(
  budget: ReturnType<typeof tokenBudget>,
  endDate: string,
  guide: number | null,
  pace: number,
) {
  const { points } = budget
  const completed = points.slice(0, -1)
  if (!budget.measured || points.some((p) => p.partial) || !completed.some((p) => p.daily != null))
    return null
  const rate = ((completed.reduce((n, p) => n + (p.daily ?? 0), 0) / completed.length) * pace) / 100
  const history = points.map((p) => p.values.reduce((a, b) => a + b, 0))
  const bounds = forecastRange(
    completed.map((p) => p.daily ?? 0),
    points.length,
    pace,
  )
  const projection = points.map((_, i) => ({
    ...bounds[i],
    label: date.format(parseDay(moveDay(endDate, i + 1))),
    value: Math.round(rate * (i + 1)),
  }))
  const crossing = guide != null && guide > 0 ? projection.find((p) => p.value >= guide)?.label : null
  return { history, projection, rate, crossing, total: projection.at(-1)!.value }
}
