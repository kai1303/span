import { dateKey, moveDay } from '../../design-system/dates.ts'
import type { AgentRole } from './model.ts'
import { cycle, dayOffset, repaired, usage, type SessionMetric } from './metrics.ts'

export const dailyMeasures = ['Token consumption', 'Rework time', 'Cycle time'] as const
export type DailyMeasure = (typeof dailyMeasures)[number]
type Contribution = {
  row: SessionMetric
  value: number | null
  partial: boolean
  tokensByStage?: Partial<Record<AgentRole, number>>
}

function summarize(entries: Contribution[], measure: DailyMeasure) {
  const known = entries.flatMap((e) => e.value ?? [])
  const total = known.reduce((a, b) => a + b, 0)
  return {
    value: !known.length ? null : measure === 'Cycle time' ? total / known.length : total,
    partial: entries.some((e) => e.partial),
  }
}

// Bucket by the visit or PR event, including sessions opened before the selected window.
export function dailyMetrics(
  rows: SessionMetric[],
  now: number,
  days: number,
  repo: string,
  measure: DailyMeasure,
) {
  const start = dayOffset(now, 1 - days)
  const dates = new Map<string, Map<string, Contribution>>()
  let unplaced = false
  for (const row of rows) {
    if (row.stage === 'discarded' || row.created > now || (repo !== 'all' && row.repository !== repo))
      continue
    function add(time: number | null | undefined, value: number | null, partial = false, role?: AgentRole) {
      if (time == null || !Number.isSafeInteger(time) || time < row.created) {
        if (row.created >= start) unplaced = true
        return
      }
      if (time < start || time > now) return
      const date = dateKey(new Date(time))
      const day = dates.get(date) ?? new Map<string, Contribution>()
      dates.set(date, day)
      const entry: Contribution = day.get(row.id) ?? { row, value: null, partial: false }
      if (value != null && Number.isSafeInteger(value) && value >= 0) {
        entry.value = (entry.value ?? 0) + value
        if (role) {
          entry.tokensByStage ??= {}
          entry.tokensByStage[role] = (entry.tokensByStage[role] ?? 0) + value
        }
      } else entry.partial = true
      entry.partial ||= partial
      day.set(row.id, entry)
    }
    if (measure === 'Cycle time') {
      if (row.pr) add(row.deliveredAt, cycle(row))
    } else if (measure === 'Rework time') {
      row.turns.forEach((turn) => {
        if (repaired(row, turn)) add(turn.started, turn.elapsedMs)
      })
    } else {
      // Receipts have no timestamps. Only a matching visit can place them on a day.
      const receipts = row.turns.map(() => [] as SessionMetric['usage'])
      for (const receipt of row.usage) {
        const i = receipt.visit
        if (i != null && row.turns[i]?.role === receipt.role) receipts[i].push({ ...receipt, visit: 0 })
        else if (row.created >= start) unplaced = true
      }
      row.turns.forEach((turn, i) => {
        if ((turn.automated || turn.implementationVisit != null) && !receipts[i].length) return
        const tokens = usage([{ ...row, turns: [turn], usage: receipts[i] }])
        add(turn.started, tokens.value, !!tokens.missing, turn.role)
      })
    }
  }
  const calendar = Array.from(dates, ([date, day]) => {
    const entries = [...day.values()].sort((a, b) => (b.value ?? -1) - (a.value ?? -1))
    return { date, entries, ...summarize(entries, measure) }
  })
  return {
    startDate: dateKey(new Date(start)),
    endDate: dateKey(new Date(now)),
    calendar,
    unplaced,
    ...summarize(
      calendar.flatMap((d) => d.entries),
      measure,
    ),
  }
}

// Align by local calendar day, including across a DST change.
export function usageTrends(rows: SessionMetric[], now: number, days: number, repo: string) {
  const previousEnd = dayOffset(now, 1 - days) - 1
  return dailyMeasures.map((measure) => {
    function series(end: number) {
      const source = dailyMetrics(rows, end, days, repo, measure)
      const { calendar, startDate, unplaced } = source
      const byDate = new Map(calendar.map((d) => [d.date, d]))
      const dates = Array.from({ length: days }, (_, i) => moveDay(startDate, i))
      // An empty day contributes nothing to a total. A daily average needs a PR.
      const values = dates.map((date) => {
        const day = byDate.get(date)
        return day ? day.value : measure === 'Cycle time' ? null : 0
      })
      function range(first: number, last: number) {
        const entries = dates.slice(first, last + 1).flatMap((date) => byDate.get(date)?.entries ?? [])
        const result = summarize(entries, measure)
        const partial = unplaced || result.partial
        return {
          value: !entries.length && !partial && measure === 'Rework time' ? 0 : result.value,
          partial,
          sessions: [...new Set(entries.map((e) => e.row))],
        }
      }
      return { source, dates, values, range, measured: calendar.some((d) => d.value != null) }
    }
    return { measure, current: series(now), prior: series(previousEnd) }
  })
}
