import type { CalendarEvent } from '../Calendar'
import { dateKey } from '../dates.ts'

/** Calendar dates and HH:mm times are local to the viewer, as in Calendar. */
export type Meeting = CalendarEvent & {
  time: string
  durationMinutes: number
  joinUrl?: string
  preparation?: string
  readOnly?: boolean
}

export function duration(minutes: number) {
  const m = Math.max(0, Math.round(minutes))
  const h = Math.floor(m / 60)
  return [h && h + 'h', (m % 60 || !h) && (m % 60) + 'm'].filter(Boolean).join(' ')
}

export function clock(ms: number) {
  return new Date(ms).toTimeString().slice(0, 5)
}

function timed(meetings: Meeting[]) {
  return meetings
    .flatMap((meeting) => {
      const start = new Date(meeting.date + 'T' + meeting.time).getTime()
      const end = start + meeting.durationMinutes * 60000
      return Number.isFinite(end) && end > start ? [{ meeting, start, end }] : []
    })
    .sort((a, b) => a.start - b.start || a.end - b.end)
}

export function currentOrNext(meetings: Meeting[], now: Date) {
  const item = timed(meetings).find((event) => event.end > now.getTime())
  if (!item) return
  const minutes = Math.ceil((item.start - now.getTime()) / 60000)
  const status =
    minutes <= 0
      ? 'In progress'
      : dateKey(now) === item.meeting.date
        ? 'In ' + duration(minutes)
        : new Date(item.start).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return { ...item, status }
}

// Clip to the working window and allocate lanes for simultaneous appointments.
// The cursor tracks the union of occupied time, so conflicts only count once.
export function dayPlan(meetings: Meeting[], date: string, from = '09:00', to = '17:00') {
  const start = new Date(date + 'T' + from).getTime()
  const end = new Date(date + 'T' + to).getTime()
  if (!(end > start)) return
  let cursor = start
  let free = 0
  const lanes: number[] = []
  const blocks = timed(meetings).flatMap((item) => {
    const left = Math.max(item.start, start)
    const right = Math.min(item.end, end)
    if (left >= right) return []
    free += Math.max(0, left - cursor)
    cursor = Math.max(cursor, right)
    const available = lanes.findIndex((t) => t <= left)
    const lane = available < 0 ? lanes.length : available
    lanes[lane] = right
    return [
      {
        ...item,
        offsetPercent: (100 * (left - start)) / (end - start),
        widthPercent: (100 * (right - left)) / (end - start),
        lane,
      },
    ]
  })
  free += end - cursor
  return {
    start,
    end,
    blocks,
    rows: Math.max(1, lanes.length),
    freeMinutes: free / 60000,
    busyMinutes: (end - start - free) / 60000,
  }
}

export function capacity(planned: number, available: number) {
  const used = Number.isFinite(planned) ? Math.max(0, planned) : 0
  const limit = Number.isFinite(available) ? Math.max(0, available) : 0
  const percent = limit ? Math.round((100 * used) / limit) : null
  return { used, limit, percent, remaining: limit - used }
}
