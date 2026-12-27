import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import {
  initialMeeting,
  meetingPlan,
  durationUntil,
  validMeetingLink,
} from '../src/domains/workspace/meetingPlan.ts'
import { meetingHistory } from '../src/domains/people/domain.ts'
import { localEntries } from '../src/domains/workspace/eventModel.ts'

const now = new Date('2026-12-21T09:40')
const draft = initialMeeting(draftItem('meeting'), now)
const busy = { id: 'g', title: 'Planning', date: draft.start, time: '10:00', durationMinutes: 30 }

test('prefills the next half hour and preserves the selected slot', () => {
  assert.equal(draft.time, '10:00')
  assert.equal(draft.minutes, 30)
  assert.equal(draft.status, 'Planned')
  const late = initialMeeting(draftItem('meeting'), new Date('2026-12-21T23:46'))
  assert.equal(late.start, '2026-12-22')
  assert.equal(late.time, '00:00')
  assert.equal(initialMeeting({ ...late, time: '14:25' }, now).time, '14:25')
})

test('moving to a suggested time avoids busy meetings and local focus blocks', () => {
  const focus = { ...draftItem('issue'), focusDate: draft.start, focusTime: '10:45', minutes: 30 }
  const events = [busy, ...localEntries([draft, focus])]
  const plan = meetingPlan(draft, events, now)
  assert.deepEqual(plan.conflicts, ['Planning'])
  assert.deepEqual(plan.suggestions, ['11:15', '11:45', '12:15'])
  for (const time of plan.suggestions)
    assert.deepEqual(meetingPlan({ ...draft, time }, events, now).conflicts, [])
  assert.equal(meetingPlan(draft, [busy], now).suggestions[0], '10:30')
})

test('ignores self, free, canceled and adjacent events, respecting a fully booked day', () => {
  const events = [
    ...localEntries([draft, { ...draft, id: 'c', status: 'Canceled' }]),
    { ...busy, busy: false },
    { ...busy, time: '09:30' },
    { ...busy, time: '10:30' },
  ]
  assert.deepEqual(meetingPlan(draft, events, now).conflicts, [])
  const allDay = meetingPlan(draft, [{ ...busy, allDay: true, time: '00:00', durationMinutes: 1440 }], now)
  assert.deepEqual(allDay.conflicts, ['Planning'])
  assert.deepEqual(allDay.suggestions, [])
  assert.deepEqual(meetingPlan(draft, [busy], new Date('2026-12-21T17:00')).suggestions, [])
})

test('custom end rolls into the next day and split Google events count once', () => {
  const minutes = durationUntil(draft.start, '23:50', '00:17')
  assert.equal(minutes, 27)
  const plan = meetingPlan(
    { ...draft, time: '23:50', minutes },
    [
      { ...busy, time: '23:30', contextId: 'same' },
      { ...busy, date: '2026-12-22', time: '00:00', contextId: 'same', id: 'second' },
    ],
    now,
  )
  assert.equal(plan.overnight, true)
  assert.equal(plan.endTime, '00:17')
  assert.deepEqual(plan.conflicts, ['Planning'])
  assert.equal(meetingPlan({ ...draft, minutes: 0 }, [], now).valid, false)
  assert.equal(meetingPlan({ ...draft, minutes: 1441 }, [], now).valid, false)
})

test('optional location and safe links reach meeting details', () => {
  const joinUrl = 'https://meet.example.com/abc'
  for (const url of ['', joinUrl]) assert.equal(validMeetingLink(url), true)
  for (const url of [
    'javascript:alert(1)',
    'http://example.com',
    'https://name:password@example.com',
    'example.com',
  ])
    assert.equal(validMeetingLink(url), false)
  const [event] = localEntries([{ ...draft, location: 'Room A', joinUrl }])
  assert.equal(event.location, 'Room A')
  assert.equal(event.joinUrl, joinUrl)
})

test('1:1 context uses only earlier sessions for the selected person and their open actions', () => {
  const one = { ...draft, category: '1:1', people: ['a'] }
  const old = { ...one, id: 'old', start: '2026-12-16', body: 'First' }
  const last = { ...old, id: 'latest', start: '2026-12-18', body: 'Next' }
  const task = { ...draftItem('issue'), sourceId: 'old' }
  const items = [
    old,
    last,
    { ...last, id: 'other', people: ['b'], start: '2026-12-19' },
    { ...last, id: 'c', status: 'Canceled', start: '2026-12-20' },
    { ...one, id: 'future' },
    task,
    { ...task, sourceId: 'other' },
    { ...task, status: 'Completed' },
  ]
  assert.deepEqual(meetingHistory(one, items, now), { meeting: last, followUps: [task] })
  assert.equal(meetingHistory({ ...one, people: ['a', 'b'] }, items, now), undefined)
  assert.equal(meetingHistory(draft, items, now), undefined)
})
