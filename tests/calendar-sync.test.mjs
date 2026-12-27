import assert from 'node:assert/strict'
import test from 'node:test'
import { previousMeetings } from '../src/domains/workspace/eventModel.ts'
import {
  placeEvents,
  swipeWeek,
  weekDates,
  weekWheel,
  weekWindow,
} from '../src/design-system/calendarLayout.ts'
import { calendarEvents } from '../src/domains/workspace/calendarEvents.ts'
import { planWorkday } from '../src/design-system/home/planner.ts'

const record = {
  calendar: 'work',
  key: 'x',
  event: { title: 'Review', start: '2026-12-31', end: '2027-01-02', all_day: true, busy: true },
}
test('all-day Google events keep their exclusive end, with distinct calendar keys and no duplicate occurrences', () => {
  const events = calendarEvents([record, record, { ...record, calendar: 'personal' }], '2027-01-01')
  assert.equal(events.size, 4)
  assert.deepEqual(
    [...events.values()].map((e) => e.date),
    ['2026-12-31', '2027-01-01', '2026-12-31', '2027-01-01'],
  )
})
test('cross-midnight events are split at local midnight', () => {
  const event = { ...record.event, start: '2027-01-01T23:30:00', end: '2027-01-02T00:45:00', all_day: false }
  const values = [...calendarEvents([{ ...record, event }], '2027-01-01').values()]
  assert.deepEqual(
    values.map((e) => [e.time, e.durationMinutes]),
    [
      ['23:30', 30],
      ['00:00', 45],
    ],
  )
})
test('read-only meetings block focus time and are never offered for moving', () => {
  const source = { ...record.event, start: '2027-01-01T10:00:00', end: '2027-01-01T11:00:00', all_day: false }
  const values = [
    ...calendarEvents(
      [
        { ...record, event: source },
        { ...record, event: source, key: 'y' },
      ],
      '2027-01-01',
    ).values(),
  ]
  const plan = planWorkday(values, new Date('2027-01-01T09:00:00'))
  assert.equal(plan.overlap, 60)
  assert.equal(plan.move, undefined)
  assert.equal(plan.meetingMinutes, 60)
})

test('expanded Google details preserve RSVP, sanitize descriptions and scope series history', () => {
  const details = {
    attendees: [{ name: 'Me', self: true, response: 'declined' }],
    description: '<script>hidden()</script><p>Agenda &amp; context</p><img src="https://example.org">',
    series: 'weekly',
    recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO,WE;INTERVAL=2'],
  }
  const prior = { ...record, contextId: 'first', event: { ...record.event, details } }
  const next = {
    ...prior,
    key: 'y',
    contextId: 'second',
    event: { ...prior.event, start: '2027-01-04', end: '2027-01-05' },
  }
  const events = [
    ...calendarEvents(
      [prior, { ...prior, calendar: 'elsewhere', contextId: 'other' }, next],
      '2027-01-02',
    ).values(),
  ]
  const current = events.at(-1)
  assert.equal(current.description, 'Agenda & context')
  assert.equal(current.busy, false)
  assert.equal(current.recurrence, 'Every 2 weeks · Mon, Wed')
  assert.deepEqual(
    previousMeetings(current, events).map((e) => e.contextId),
    ['first'],
  )
  assert.deepEqual(previousMeetings({ ...current, series: undefined }, events), [])
})

test('calendar week spans the year boundary and overlapping times share lanes only as needed', () => {
  assert.deepEqual(weekDates('2027-01-03'), [
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
    '2027-01-03',
  ])
  const row = (time, durationMinutes) => ({ date: '2027-01-01', title: time, time, durationMinutes })
  const layout = placeEvents([
    row('10:00', 30),
    row('09:00', 60),
    row('09:15', 30),
    { ...row('00:00', 1440), allDay: true },
  ])
  assert.deepEqual(
    layout.map((b) => [b.lane, b.columns]),
    [
      [0, 2],
      [1, 2],
      [0, 1],
    ],
  )
})

test('week navigation keeps the selected day in view across breakpoints and year boundaries', () => {
  const day = '2027-01-03'
  const week = weekDates(day)
  assert.deepEqual(weekWindow(day, 360), { week, days: [day] })
  assert.deepEqual(weekWindow(day, 620).days, week.slice(4))
  assert.deepEqual(weekWindow(week[0], 620).days, week.slice(0, 3))
  assert.deepEqual(weekWindow(week[4], 620).days, week.slice(3, 6))
  assert.deepEqual(weekWindow(day, 990).days, week)
})

test('horizontal swipes change weeks and short, diagonal or vertical gestures stay put', () => {
  assert.equal(swipeWeek(-100, 5), 1)
  assert.equal(swipeWeek(75, -28), -1)
  assert.equal(swipeWeek(38, 0), 0)
  assert.equal(swipeWeek(-74, 51), 0)
  assert.equal(swipeWeek(2, -115), 0)
})

test('trackpad deltas accumulate once per gesture and reset after momentum', () => {
  const scroll = weekWheel()
  assert.equal(scroll(22, 1), 0)
  assert.equal(scroll(30, 17), 1)
  assert.equal(scroll(120, 34), 0)
  assert.equal(scroll(90, 145), 0)
  assert.equal(scroll(-60, 400), -1)
  assert.equal(scroll(-50, 420), 0)
})

test('adjacent quarter-hour meetings get full widths', () => {
  const rows = ['09:00', '09:15', '09:30'].map((time) => ({
    date: '2026-12-21',
    title: 'Check in',
    time,
    durationMinutes: 15,
  }))
  assert.deepEqual(
    placeEvents(rows).map((r) => r.columns),
    [1, 1, 1],
  )
})
