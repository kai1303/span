import { dateKey } from '../dates.ts'
import { dayPlan, duration, type Meeting } from './schedule.ts'

export const plannerTabs = ['Next up', 'Focus time', 'Month'] as const
export type FocusTask = Pick<Meeting, 'id' | 'title' | 'durationMinutes'>
const minute = 60000

export type DayBlock = NonNullable<ReturnType<typeof dayPlan>>['blocks'][number]

export function upcomingBlocks(blocks: DayBlock[], now: Date) {
  const time = now.getTime()
  const remaining = blocks.filter((block) => block.end > time)
  const next = remaining.find((block) => block.start > time)
  return remaining.map((block) => {
    const minutes = Math.ceil((block.start - time) / minute)
    const status = minutes <= 0 ? 'In progress' : block === next ? 'In ' + duration(minutes) : undefined
    return { block, status }
  })
}

// Work in absolute time so local date boundaries agree with the daily timeline.
export function planWorkday(meetings: Meeting[], now: Date, focus?: Meeting) {
  const date = dateKey(now)
  const calendar = dayPlan(meetings, date)!
  const plan = focus ? dayPlan([...meetings, focus], date)! : calendar
  const { start, end, blocks } = plan
  const earliest = Math.max(start, Math.ceil(now.getTime() / minute) * minute)
  const gaps: { start: number; end: number; minutes: number }[] = []
  let cursor = earliest
  function gap(stop: number) {
    if (stop > cursor) gaps.push({ start: cursor, end: stop, minutes: (stop - cursor) / minute })
  }
  for (const b of blocks) {
    gap(b.start)
    cursor = Math.max(cursor, b.end)
  }
  gap(end)
  const opening = gaps.slice().sort((a, b) => b.minutes - a.minutes)[0]
  // Merge simultaneous conflicts so a triple booking still counts each minute once.
  const clashes = new Set<string>()
  const spans: { start: number; end: number }[] = []
  for (const [i, b] of blocks.entries()) {
    for (let j = 0; j < i; j++) {
      const a = blocks[j]
      const left = Math.max(start, b.start)
      const right = Math.min(end, a.end, b.end)
      if (right <= left) continue
      clashes.add(a.meeting.id)
      clashes.add(b.meeting.id)
      const prev = spans.at(-1)
      if (prev && prev.end >= left) prev.end = Math.max(prev.end, right)
      else spans.push({ start: left, end: right })
    }
  }
  // Intersect the merged spans with each booking to avoid double-counting triple bookings.
  const overlapMinutes = (from: number, to: number) =>
    spans.reduce(
      (total, span) => total + Math.max(0, Math.min(to, span.end) - Math.max(from, span.start)) / minute,
      0,
    )
  const overlap = overlapMinutes(start, end)
  const conflicts = blocks.filter((b) => clashes.has(b.meeting.id))
  const overlapByMeeting = new Map(conflicts.map((b) => [b.meeting.id, overlapMinutes(b.start, b.end)]))
  const choices = conflicts
    .filter((b) => !b.meeting.readOnly && b.meeting !== focus && b.start >= earliest)
    .flatMap((b) => {
      const length = b.meeting.durationMinutes * minute
      return gaps
        .filter((g) => g.end - g.start >= length)
        .map((g) => {
          const target = g.end <= b.start ? g.end - length : g.start
          return {
            meeting: b.meeting,
            target,
            spare: g.end - g.start - length,
            distance: Math.abs(target - b.start),
          }
        })
    })
  const move = choices.sort(
    (a, b) =>
      a.meeting.durationMinutes - b.meeting.durationMinutes ||
      a.spare - b.spare ||
      a.distance - b.distance ||
      a.target - b.target,
  )[0]
  return {
    ...plan,
    meetingMinutes: calendar.busyMinutes,
    focusMinutes: plan.busyMinutes - calendar.busyMinutes,
    opening,
    gaps,
    overlap,
    overlapByMeeting,
    conflicts,
    move,
    clashes,
  }
}

// Keep keyboard traversal in time order, including the openings that can fit an issue.
export type WorkdaySlot = {
  key: string
  start: number
  end: number
  minutes: number
  meeting?: Meeting
  overlap?: number
  lane: number
}

export function workdaySlots(plan: ReturnType<typeof planWorkday>, shortestTask?: number) {
  const slots: WorkdaySlot[] = plan.blocks.map(({ meeting, start, end, lane }) => ({
    key: 'event-' + meeting.id,
    meeting,
    start,
    end,
    lane,
    minutes: meeting.durationMinutes,
    overlap: plan.overlapByMeeting.get(meeting.id),
  }))
  if (shortestTask) {
    for (const gap of plan.gaps) {
      if (gap.minutes >= shortestTask) slots.push({ ...gap, key: 'gap-' + gap.end, lane: 0 })
    }
  }
  return slots.sort((a, b) => a.start - b.start)
}
