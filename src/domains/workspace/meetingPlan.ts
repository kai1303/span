import type { RecordItem } from '../../workspace.ts'
import { dateKey, moveDay } from '../../design-system/dates.ts'
import { clock } from '../../design-system/home/schedule.ts'
import type { CalendarEntry } from '../../design-system/EventDetailPanel'
import { parseTime } from '../../design-system/timeValues.ts'

const minute = 60000
const timestamp = (day: string, time: string) => +new Date(day + 'T' + time)
export function initialMeeting(item: RecordItem, now: Date) {
  const next = new Date(Math.ceil(+now / (30 * minute)) * 30 * minute)
  const start = item.start || dateKey(item.time ? now : next)
  return {
    ...item,
    status: !item.updated && item.status === 'Backlog' ? ('Planned' as const) : item.status,
    start,
    time: item.time || (start === dateKey(next) ? clock(+next) : '10:00'),
    category: item.category || 'Meeting',
    minutes: item.minutes ?? 30,
  }
}

export function durationUntil(day: string, time: string, end: string) {
  const from = timestamp(day, time)
  const until = timestamp(end > time ? day : moveDay(day, 1), end)
  return (until - from) / minute
}

export function validMeetingLink(value = '') {
  if (!value.trim()) return true
  try {
    const url = new URL(value.trim())
    return url.protocol === 'https:' && !url.username && !url.password && url.href.length <= 4096
  } catch {
    return false
  }
}

export function meetingPlan(item: RecordItem, events: CalendarEntry[], now: Date) {
  const { start: day, time = '', minutes = 0 } = item
  const start = timestamp(day, time)
  const end = start + minutes * minute
  const valid =
    !!day &&
    parseTime(time) === time &&
    clock(start) === time &&
    Number.isInteger(minutes) &&
    minutes > 0 &&
    minutes <= 1440
  const result = {
    valid,
    endTime: valid ? clock(end) : '',
    overnight: valid && dateKey(new Date(end)) !== day,
    conflicts: [] as string[],
    suggestions: [] as string[],
  }
  if (!valid || item.status === 'Canceled') return result
  const busy = events
    .filter((e) => e.id !== item.id && e.busy !== false)
    .map((e) => {
      const from = timestamp(e.date, e.time)
      return { from, until: from + e.durationMinutes * minute, entry: e }
    })
  const overlaps = (at: number) => busy.filter((b) => b.from < at + minutes * minute && b.until > at)
  const seen = new Set<string>()
  for (const { entry } of overlaps(start)) {
    const id = entry.contextId ?? entry.id
    if (!seen.has(id)) result.conflicts.push(entry.title)
    seen.add(id)
  }
  if (result.conflicts.length) {
    const options: number[] = []
    const close = timestamp(day, '17:00')
    for (let t = timestamp(day, '09:00'); t + minutes * minute <= close; t += 15 * minute) {
      if (t >= +now && !overlaps(t).length) options.push(t)
    }
    // Prefer later openings, then the nearest earlier times on the same day.
    const later = options.filter((t) => t > start)
    const earlier = options.filter((t) => t < start).reverse()
    for (const t of [...later, ...earlier]) {
      if (result.suggestions.some((s) => Math.abs(timestamp(day, s) - t) < minutes * minute)) continue
      result.suggestions.push(clock(t))
      if (result.suggestions.length === 3) break
    }
  }
  return result
}
