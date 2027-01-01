import { dayPlan, type Meeting } from '../../../design-system/home/schedule.ts'
import { moveDay } from '../../../design-system/dates.ts'
import { schedule } from '../domain.ts'
import type { RecordItem } from '../../../workspace.ts'
import type { Log } from './model.ts'

export function focusWeek(
  items: RecordItem[],
  external: (Meeting & { allDay?: boolean; busy?: boolean })[],
  logs: Log[],
  end: string,
) {
  const local = schedule(items)
  const ids = new Set(items.filter((r) => r.kind === 'issue').map((r) => r.id))
  const planned = local.filter((e) => ids.has(e.id))
  const meetings = [
    ...local.filter((e) => !ids.has(e.id)),
    ...external.filter((e) => !e.allDay && e.busy !== false),
  ]
  return Array.from({ length: 7 }, (_, i) => {
    const date = moveDay(end, i - 6)
    const day = dayPlan(meetings, date)!
    let cursor = day.start,
      longest = 0,
      short = 0
    function gap(to: number) {
      const minutes = (to - cursor) / 60000
      if (minutes <= 0) return
      longest = Math.max(longest, minutes)
      if (minutes < 30) short += minutes
    }
    for (const block of day.blocks) {
      gap(block.start)
      cursor = Math.max(cursor, block.end)
    }
    gap(day.end)
    const log = logs.find((l) => l.date === date)
    return {
      date,
      meeting: day.busyMinutes,
      longest,
      short,
      log,
      planned: log?.planned ?? dayPlan(planned, date)!.busyMinutes,
    }
  })
}
export function focusTotals(days: ReturnType<typeof focusWeek>) {
  const recorded = days.flatMap((d) => (d.log ? [d.log] : []))
  return {
    count: recorded.length,
    planned: recorded.reduce((s, l) => s + l.planned, 0),
    actual: recorded.reduce((s, l) => s + l.actual, 0),
    interruptions: recorded.reduce((s, l) => s + l.interruptions, 0),
    meeting: days.reduce((s, d) => s + d.meeting, 0),
    short: days.reduce((s, d) => s + d.short, 0),
  }
}
