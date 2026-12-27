import { dateKey, moveDay } from '../../design-system/dates.ts'
import type { CalendarEntry } from '../../design-system/EventDetailPanel'
import { plainDescription, recurrenceLabel, type GoogleDetails } from './eventModel.ts'
export type GoogleRow = {
  key: string
  calendar: string
  contextId?: string
  label?: string
  event: {
    title: string
    start: string
    end: string
    all_day: boolean
    busy: boolean
    details?: GoogleDetails
  }
}
export function calendarEvents(rows: GoogleRow[], today: string) {
  const events = new Map<string, CalendarEntry>()
  const min = moveDay(today, -90),
    max = moveDay(today, 90)
  for (const { key, calendar, event, contextId, label } of rows) {
    const d = event.details
    const description = plainDescription(d?.description)
    const participants = d?.attendees ?? []
    const { start, end, title, all_day: allDay, busy } = event
    const from = new Date(allDay ? start + 'T00:00:00' : start)
    const until = new Date(allDay ? end + 'T00:00:00' : end)
    if (!(from < until)) continue
    let date = dateKey(from)
    if (date < min) date = min
    for (; date <= max && new Date(date + 'T00:00:00') < until; date = moveDay(date, 1)) {
      const a = new Date(Math.max(from.getTime(), new Date(date + 'T00:00:00').getTime()))
      const b = Math.min(until.getTime(), new Date(moveDay(date, 1) + 'T00:00:00').getTime())
      const id = 'google:' + JSON.stringify([calendar, key, date])
      events.set(id, {
        id,
        title,
        calendar: label || calendar,
        contextId,
        startsAt: start,
        endsAt: end,
        organizer: d?.organizer,
        participants,
        location: d?.location,
        description,
        joinUrl: d?.conference || undefined,
        original: d?.original,
        series: d?.series ? JSON.stringify([calendar, d.series]) : undefined,
        recurrence: recurrenceLabel(d?.recurrence, d?.series),
        date,
        allDay,
        time: allDay ? '00:00' : a.toTimeString().slice(0, 5),
        durationMinutes: Math.max(1, Math.round((b - a.getTime()) / 60000)),
        detail: allDay ? 'All day · Google Calendar' : 'Google Calendar',
        tone: 'mint',
        readOnly: true,
        busy: busy && !participants.some((p) => p.self && p.response === 'declined'),
      })
    }
  }
  return events
}
