import { dateKey } from '../../design-system/dates.ts'
import type { modelRows } from './metricAnalysis.ts'
import { dayOffset, fraction, mean, metricLabel, ratio } from './metrics.ts'

type Group = ReturnType<typeof modelRows>[number]
type Sample = Group['samples'][number]
export const rankings = ['Tokens', 'Time', 'First pass', 'Retries'] as const
export const totals = ['Tokens', 'Calls', 'Time'] as const
type Ranking = (typeof rankings)[number]
type Total = (typeof totals)[number]

export function modelLabel(model: string) {
  const name = model.replace(/^gpt-([\d.]+)-(.+)$/i, '$2 $1')
  return name.charAt(0).toUpperCase() + name.slice(1)
}

const short = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
function calendar(samples: Sample[], now: number, days: number, offset = 0) {
  const dates = Array.from({ length: days }, (_, i) => dayOffset(now, i + 1 - days - offset))
  const buckets = new Map(dates.map((d) => [d, [] as Sample[]]))
  for (const item of samples) buckets.get(dayOffset(item.row.created, 0))?.push(item)
  return dates.map((day) => ({
    date: dateKey(new Date(day)),
    label: short.format(day),
    samples: buckets.get(day)!,
  }))
}

function rankValue(items: Sample[], sort: Ranking) {
  if (sort === 'First pass') return fraction(items.map((s) => s.passed)).percent
  if (sort === 'Retries') return ratio(items.filter((s) => s.repeated).length, items.length)
  return mean(items.map((s) => (sort === 'Tokens' ? s.tokens : s.ms)))
}

export function modelRanking(groups: Group[], now: number, days: number, sort: Ranking) {
  const unit = sort === 'Tokens' ? 'tokens' : sort === 'Time' ? 'duration' : 'percent'
  const step = days === 90 ? 7 : days === 30 ? 3 : 1
  return groups.map((group) => {
    const { samples, model, effort } = group
    const name = modelLabel(model) + ' · ' + effort
    const dates = calendar(samples, now, days)
    const trend = []
    for (let i = 0; i < dates.length; i += step) {
      trend.push(
        rankValue(
          dates.slice(i, i + step).flatMap((d) => d.samples),
          sort,
        ),
      )
    }
    const value = rankValue(samples, sort)
    const count =
      sort === 'First pass'
        ? group.first.total
        : sort === 'Tokens'
          ? group.measured
          : sort === 'Time'
            ? samples.filter((s) => s.ms != null).length
            : samples.length
    const display = metricLabel(value, unit) + ' · ' + count + (count === 1 ? ' session' : ' sessions')
    // Session outcomes are distinct from the success of any individual model call.
    const reliability = dates.map(({ label, samples }) => {
      const known = samples.filter((s) => s.passed != null || s.row.stage === 'failed')
      return {
        label,
        total: known.length,
        passed: known.filter((s) => s.passed != null).length,
        rows: known.map((s) => s.row),
      }
    })
    return { name, value, trend, display, reliability, group }
  })
}

export function modelUsage(groups: Group[], previous: Group[], now: number, days: number, measure: Total) {
  function series(groups: Group[], offset: number) {
    const calendarDays = calendar(
      groups.flatMap((g) => g.samples),
      now,
      days,
      offset,
    )
    const key = measure === 'Tokens' ? 'tokens' : measure === 'Time' ? 'ms' : 'calls'
    function range(first: number, last: number) {
      const items = calendarDays.slice(first, last + 1).flatMap((d) => d.samples)
      const known = items.filter((s) => s[key] != null)
      const sessions = known.map((s) => s.row)
      return {
        value: known.length ? known.reduce((sum, s) => sum + s[key]!, 0) : null,
        partial: known.length !== items.length,
        sessions,
        detail: sessions.length + (sessions.length === 1 ? ' session' : ' sessions'),
      }
    }
    const values = calendarDays.map((day, i) => (day.samples.length ? range(i, i).value : 0))
    return {
      dates: calendarDays.map((d) => d.date),
      values,
      range,
      measured: range(0, days - 1).value != null,
    }
  }
  return { measure, current: series(groups, 0), prior: series(previous, days) }
}
