import { dateKey } from '../../design-system/dates.ts'
import { compact, dayOffset, firstPass, mean, ratio, usage, waiting, type SessionMetric } from './metrics.ts'

export type SessionMeasure = 'Decision wait' | 'Queue wait' | 'Cached input' | 'First pass'

// Group by session start, just like the headline metrics. Keep the numerators and
// denominators so a date selection never averages daily averages or percentages.
function contribution(row: SessionMetric, measure: SessionMeasure, now: number) {
  if (measure === 'Cached input') {
    const { mix, missing } = usage([row])
    return {
      row,
      amount: mix.cached,
      weight: mix.cached + mix.uncached,
      partial: missing > 0 || mix.measured < row.usage.length,
    }
  }
  if (measure === 'First pass') {
    const pass = firstPass(row)
    return { row, amount: Number(pass), weight: pass == null ? 0 : 1, partial: false }
  }
  const time = mean([measure === 'Decision wait' ? waiting(row, now) : row.timing?.queueMs])
  return { row, amount: time ?? 0, weight: time == null ? 0 : 1, partial: time == null }
}

export function sessionTrend(
  measure: SessionMeasure,
  rows: SessionMetric[],
  previous: SessionMetric[],
  now: number,
  days: number,
) {
  function series(group: SessionMetric[], offset: number) {
    const dates = Array.from({ length: days }, (_, i) =>
      dateKey(new Date(dayOffset(now, i + 1 - days - offset))),
    )
    const buckets = new Map(dates.map((d) => [d, [] as ReturnType<typeof contribution>[]]))
    for (const row of group) {
      buckets.get(dateKey(new Date(row.created)))?.push(contribution(row, measure, now))
    }
    function range(first: number, last: number) {
      const entries = dates.slice(first, last + 1).flatMap((d) => buckets.get(d)!)
      const sessions = entries.filter((e) => e.weight > 0).map((e) => e.row)
      const amount = entries.reduce((sum, e) => sum + e.amount, 0)
      const weight = entries.reduce((sum, e) => sum + e.weight, 0)
      const partial = entries.some((e) => e.partial)
      if (measure === 'First pass' || measure === 'Cached input') {
        const detail =
          measure === 'First pass'
            ? amount + ' of ' + weight + ' reviewed sessions'
            : compact(amount) + ' of ' + compact(weight) + ' input tokens'
        return { sessions, value: ratio(amount, weight), partial, detail }
      }
      return {
        sessions,
        value: weight ? amount / weight : null,
        partial,
        detail: 'Average across ' + weight + (weight === 1 ? ' session' : ' sessions'),
      }
    }
    const values = dates.map((_, i) => range(i, i).value)
    return { dates, values, range, measured: values.some((v) => v != null) }
  }
  return { measure, current: series(rows, 0), prior: series(previous, days) }
}
