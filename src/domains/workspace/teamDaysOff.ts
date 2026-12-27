import type { CalendarEntry } from '../../design-system/EventDetailPanel'
import { calendarDays, parseDay } from '../../design-system/dates.ts'
import { weekDates } from '../../design-system/calendarLayout.ts'
import type { RecordItem } from '../../workspace.ts'

type DayOff = CalendarEntry & { personId: string }

// Expand only the visible grid. Agenda represents a whole absence with one row.
export function teamDaysOff(items: RecordItem[], mode: string, day: string, today: string) {
  const dates = mode === 'Month' ? calendarDays(day) : mode === 'Week' ? weekDates(day) : [today]
  const rows: DayOff[] = []
  for (const person of items) {
    if (person.kind !== 'person') continue
    for (const { start, end } of person.daysOff ?? []) {
      const visible =
        mode === 'Agenda'
          ? [start < today && today <= end ? today : start]
          : dates.filter((date) => start <= date && date <= end)
      if (!visible.length) continue
      const span = new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: end.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
      }).formatRange(parseDay(start), parseDay(end))
      for (const date of visible) {
        rows.push({
          id: 'day-off:' + person.id + ':' + date,
          personId: person.id,
          date,
          time: '00:00',
          durationMinutes: 1440,
          allDay: true,
          busy: false,
          away: true,
          tone: 'amber',
          title: 'Off · ' + person.title,
          detail: 'Days off · ' + span,
        })
      }
    }
  }
  return rows
}
