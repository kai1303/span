import type { CalendarEntry } from './EventDetailPanel'
import { moveDay, parseDay } from './dates.ts'
export function weekDates(day: string) {
  const monday = moveDay(day, -((parseDay(day).getDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, i) => moveDay(monday, i))
}
export function minute(time: string) {
  const [hour, min] = time.split(':').map(Number)
  return hour * 60 + min
}
export function ordered(rows: CalendarEntry[]) {
  return [...rows].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      Number(!!b.allDay) - Number(!!a.allDay) ||
      a.time.localeCompare(b.time) ||
      a.title.localeCompare(b.title),
  )
}
export function placeEvents(rows: CalendarEntry[]) {
  const blocks: { event: CalendarEntry; start: number; end: number; lane: number; columns: number }[] = []
  let group = 0
  const until: number[] = []
  for (const event of ordered(rows.filter((e) => !e.allDay))) {
    const start = minute(event.time),
      end = Math.min(1440, start + Math.max(15, event.durationMinutes))
    if (until.every((stop) => stop <= start)) {
      group = blocks.length
      until.length = 0
    }
    const free = until.findIndex((stop) => stop <= start)
    const lane = free < 0 ? until.length : free
    until[lane] = end
    blocks.push({ event, start, end, lane, columns: until.length })
    if (free < 0) for (let j = group; j < blocks.length; j++) blocks[j].columns = until.length
  }
  return blocks
}

// A column needs room for a meeting title and its time range.
export function weekWindow(day: string, width: number) {
  const week = weekDates(day)
  const count = width >= 850 ? 7 : width >= 530 ? 3 : 1
  const start = Math.max(0, Math.min(7 - count, week.indexOf(day) - Math.floor(count / 2)))
  return { week, days: week.slice(start, start + count) }
}

export function swipeWeek(dx: number, dy: number) {
  if (Math.abs(dx) < 48 || Math.abs(dx) <= Math.abs(dy) * 1.5) return 0
  return dx < 0 ? 1 : -1
}

// Consume the momentum tail of a trackpad gesture before allowing another turn.
export function weekWheel() {
  let last = -Infinity
  let distance = 0
  let turned = false
  return (dx: number, time: number) => {
    if (time - last > 180) {
      distance = 0
      turned = false
    }
    last = time
    if (turned) return 0
    distance += dx
    const step = swipeWeek(-distance, 0)
    turned = step !== 0
    return step
  }
}
