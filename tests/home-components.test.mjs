import test from 'node:test'
import assert from 'node:assert/strict'
import { dayPlan, currentOrNext, capacity, duration } from '../src/design-system/home/schedule.ts'

const date = '2026-12-18'
const at = (time) => new Date(date + 'T' + time)
const meeting = (time, durationMinutes, day = date) => ({
  id: time,
  title: 'Sync',
  date: day,
  time,
  durationMinutes,
})

test('timeline uses the workday as the origin for both position and duration', () => {
  const { blocks, busyMinutes, freeMinutes } = dayPlan(
    [meeting('14:00', 60), meeting('09:30', 30), meeting('11:00', 45)],
    date,
  )
  assert.deepEqual(
    blocks.map((b) => [b.offsetPercent, b.widthPercent]),
    [
      [6.25, 6.25],
      [25, 9.375],
      [62.5, 12.5],
    ],
  )
  assert.equal(busyMinutes, 135)
  assert.equal(freeMinutes, 345)
})
test('conflicts get separate lanes but count once against available time', () => {
  const plan = dayPlan(
    [meeting('09:30', 60), meeting('08:45', 60), meeting('09:45', 15), meeting('16:30', 75)],
    date,
  )
  assert.equal(plan.rows, 2)
  assert.deepEqual(
    plan.blocks.map((b) => b.lane),
    [0, 1, 0, 0],
  )
  assert.equal(plan.busyMinutes, 120)
  assert.equal(plan.freeMinutes, 360)
})
test('invalid meetings and events outside the workday leave the day open', () => {
  assert.equal(
    dayPlan(
      [meeting('10:00', -5), meeting('invalid', 10), meeting('17:00', 25), meeting('08:00', 60)],
      date,
    ).freeMinutes,
    480,
  )
  assert.equal(dayPlan([], date, '11:00', '10:00'), undefined)
})
test('next meeting becomes active at its start and leaves at the end', () => {
  const meetings = [meeting('11:00', 45), meeting('10:00', 60)]
  assert.equal(currentOrNext(meetings, at('09:15')).status, 'In 45m')
  assert.equal(currentOrNext(meetings, at('10:00')).status, 'In progress')
  assert.equal(currentOrNext(meetings, at('11:00')).meeting.time, '11:00')
  assert.equal(currentOrNext(meetings, at('11:45')), undefined)
})
test('meeting windows can cross midnight', () => {
  const meetings = [meeting('23:45', 30, '2026-12-17'), meeting('01:00', 15, '2026-12-19')]
  assert.equal(currentOrNext(meetings, at('00:01')).status, 'In progress')
  assert.equal(dayPlan(meetings, date, '00:00', '01:00').busyMinutes, 15)
  assert.equal(currentOrNext(meetings, at('17:00')).status, 'Dec 19')
})
test('capacity retains overbooking and handles days without a budget', () => {
  assert.equal(capacity(540, 480).remaining, -60)
  assert.equal(capacity(60, 0).percent, null)
  assert.equal(capacity(405, 480).percent, 84)
  assert.equal(duration(405), '6h 45m')
  assert.equal(duration(0), '0m')
})
