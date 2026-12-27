import test from 'node:test'
import assert from 'node:assert/strict'
import { planWorkday, plannerTabs, upcomingBlocks, workdaySlots } from '../src/design-system/home/planner.ts'
import { workdayLayout } from '../src/design-system/home/workdayLayout.ts'
import { clock } from '../src/design-system/home/schedule.ts'
const date = '2026-12-16'
const now = new Date(date + 'T09:40')
const item = (time, durationMinutes = 30) => ({ id: time, date, time, title: 'Sync', durationMinutes })
const sample = [
  item('09:00'),
  item('10:00'),
  item('11:00', 45),
  item('11:30'),
  item('13:00', 60),
  item('16:00'),
]
test('calendar tabs stay fixed and back-to-back meetings have no conflict', () => {
  assert.deepEqual(plannerTabs, ['Next up', 'Focus time', 'Month'])
  const plan = planWorkday([item('10:00'), item('10:30')], now)
  assert.equal(plan.overlap, 0)
  assert.equal(plan.clashes.size, 0)
})

test('overlap is counted once and a move fits before the 1:1', () => {
  const p = planWorkday(sample, now)
  assert.deepEqual([p.meetingMinutes, p.freeMinutes, p.overlap], [210, 270, 15])
  assert.equal(p.move.meeting.id, '11:30')
  assert.equal(clock(p.move.target), '10:30')
  const next = planWorkday(
    sample.map((m) => (m === p.move.meeting ? { ...m, time: clock(p.move.target) } : m)),
    now,
  )
  assert.deepEqual([next.meetingMinutes, next.overlap], [225, 0])
})
test('reserving focus reduces available time without changing meeting totals', () => {
  const p = planWorkday(sample, now)
  assert.equal(clock(p.opening.start), '14:00')
  assert.equal(p.opening.minutes, 120)
  const reserved = planWorkday(sample, now, item('14:00', 90))
  assert.deepEqual([reserved.meetingMinutes, reserved.focusMinutes, reserved.freeMinutes], [210, 90, 180])
})
test('openings exclude elapsed minutes, meetings outside work and full days', () => {
  assert.equal(planWorkday([item('18:00')], now).opening.minutes, 440)
  assert.equal(planWorkday([item('08:00', 600)], now).opening, undefined)
  assert.equal(planWorkday([], new Date(date + 'T17:00')).opening, undefined)
})
test('nested simultaneous conflicts are merged and ongoing events stay put', () => {
  const p = planWorkday([item('09:00', 90), item('09:10', 60), item('09:20', 30)], now)
  assert.equal(p.overlap, 60)
  assert.equal(p.move, undefined)
})

test('agenda shows the next start and keeps later events available', () => {
  const { blocks } = planWorkday(sample, now)
  const upcoming = upcomingBlocks(blocks, now)
  assert.deepEqual(
    upcoming.map(({ block }) => block.meeting.time),
    ['10:00', '11:00', '11:30', '13:00', '16:00'],
  )
  assert.deepEqual(
    upcoming.map(({ status }) => status),
    ['In 20m', undefined, undefined, undefined, undefined],
  )
})
test('agenda includes ongoing events until the minute they end', () => {
  const { blocks } = planWorkday(sample, now)
  const at = (time) => upcomingBlocks(blocks, new Date(date + 'T' + time))
  assert.deepEqual(
    at('10:00')
      .slice(0, 2)
      .map(({ status }) => status),
    ['In progress', 'In 1h'],
  )
  assert.equal(at('10:30')[0].block.meeting.time, '11:00')
  assert.equal(at('11:30').filter(({ status }) => status === 'In progress').length, 2)
  assert.deepEqual(at('16:30'), [])
})

test('timeline overlap is local to a meeting and counts simultaneous minutes once', () => {
  const { overlapByMeeting } = planWorkday(
    [item('08:30', 60), item('08:40', 40), item('09:10'), item('09:40'), ...sample.slice(2)],
    now,
  )
  assert.equal(overlapByMeeting.get('08:30'), 30)
  assert.equal(overlapByMeeting.get('08:40'), 20)
  assert.equal(overlapByMeeting.get('09:10'), 20)
  assert.equal(overlapByMeeting.has('09:40'), false)
  assert.equal(overlapByMeeting.get('11:00'), 15)
  assert.equal(overlapByMeeting.get('11:30'), 15)
})

test('focus actions follow the timeline and only appear where a task fits', () => {
  const plan = planWorkday(sample, now)
  const slots = workdaySlots(plan, 30)
  assert.deepEqual(
    slots.map((s) => s.meeting?.title ?? clock(s.start)),
    ['Sync', 'Sync', '10:30', 'Sync', 'Sync', '12:00', 'Sync', '14:00', 'Sync', '16:30'],
  )
  const noon = slots.find((s) => !s.meeting && clock(s.start) === '12:00')
  assert.equal(clock(noon.end), '13:00')
  assert.equal(plan.gaps.find((g) => g.end === noon.end).minutes, 60)
  assert.deepEqual(
    workdaySlots(plan, 90)
      .filter((s) => !s.meeting)
      .map((s) => clock(s.start)),
    ['14:00'],
  )
  assert.equal(workdaySlots(plan).length, sample.length)
})

test('an empty day offers only the unelapsed part of working hours', () => {
  const [slot] = workdaySlots(planWorkday([], now), 15)
  assert.equal(clock(slot.start), '09:40')
  assert.equal(clock(slot.end), '17:00')
  assert.equal(workdaySlots(planWorkday([], new Date(date + 'T17:00')), 15).length, 0)
})

test('single meetings and openings fill the track with four pixels of inset on each side', () => {
  assert.deepEqual(workdayLayout(planWorkday([], now)), { height: 48, slots: [] })
  const { height, slots } = workdayLayout(planWorkday([item('10:00'), item('10:30')], now), 15)
  assert.equal(height, 48)
  assert.deepEqual(
    slots.map((s) => [s.top, s.height, s.barHeight]),
    Array(4).fill([0, 48, 40]),
  )
})

test('chained overlaps reuse two equal rows until the group ends', () => {
  const plan = planWorkday([item('10:00'), item('10:15'), item('10:30'), item('11:00')], now)
  const { height, slots } = workdayLayout(plan)
  assert.equal(height, 48)
  assert.deepEqual(
    slots.map((s) => [s.top, s.barHeight]),
    [
      [0, 16],
      [24, 16],
      [0, 16],
      [0, 40],
    ],
  )
})

test('triple booking grows the track while separate pairs and single meetings use all the space', () => {
  const plan = planWorkday([item('10:00', 60), item('10:05'), item('10:10'), ...sample.slice(2, 5)], now)
  const { height, slots } = workdayLayout(plan)
  assert.equal(height, 72)
  assert.deepEqual(
    slots.map((s) => [s.top, s.height, s.barHeight]),
    [
      [0, 24, 16],
      [24, 24, 16],
      [48, 24, 16],
      [0, 36, 28],
      [36, 36, 28],
      [0, 72, 64],
    ],
  )
})
