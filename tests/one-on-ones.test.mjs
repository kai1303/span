import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { conversations, newSession } from '../src/domains/people/conversations.ts'
import { meetingBody, readAgenda } from '../src/domains/people/meetingNotes.ts'

const maya = { ...draftItem('person'), id: 'maya', title: 'Maya Chen', cadence: 'Weekly' }
const leo = { ...draftItem('person'), id: 'leo', title: 'Leo Tran' }
const aria = { ...draftItem('stakeholder'), id: 'aria', title: 'Aria Park' }
const now = new Date('2026-12-16T09:40')
const meeting = (person, time, status = 'Planned') => ({
  ...draftItem('meeting'),
  status,
  time,
  category: '1:1',
  start: '2026-12-16',
  minutes: 30,
  people: [person.id],
})

test('the next team conversation wins over alphabetical order and stakeholders stay separate', () => {
  const items = [aria, leo, maya, meeting(aria, '09:30'), meeting(maya, '10:30'), meeting(leo, '11:00')]
  const list = conversations(items, now)
  assert.equal(list.selected.person, maya)
  assert.deepEqual(
    list.team.map((r) => r.person),
    [maya, leo],
  )
  assert.equal(conversations(items, now, 'aria').selected.person, aria)
  assert.equal(conversations(items, now, 'unknown').selected, undefined)
  assert.equal(conversations([], now).selected, undefined)
})

test('includes a live session, orders future meetings, and retains previous records only for the participant', () => {
  const items = [
    leo,
    maya,
    meeting(maya, '09:10'),
    meeting(maya, '09:30'),
    meeting(maya, '12:00'),
    meeting(maya, '08:10', 'Completed'),
    meeting(maya, '09:20', 'Canceled'),
    meeting(leo, '08:30'),
  ]
  const { selected, team } = conversations(items, now)
  assert.deepEqual(
    selected.upcoming.map((m) => m.time),
    ['09:30', '12:00'],
  )
  assert.deepEqual(
    selected.history.map((m) => m.time),
    ['09:20', '09:10', '08:10'],
  )
  assert.equal(team[1].next, undefined)
  assert.equal(team[1].history.length, 1)
})

test('scheduling preselects the person, skips occupied half hours and rolls forward after work', () => {
  const booking = newSession([meeting(leo, '10:00')], maya, now)
  assert.deepEqual(booking.people, ['maya'])
  assert.equal(booking.title, '1:1 with Maya Chen')
  assert.equal(booking.time, '10:30')
  assert.equal(newSession([], maya, new Date('2026-12-16T16:55')).start, '2026-12-17')
  assert.equal(newSession([meeting(maya, '09:00', 'Completed')], maya, now).start, '2026-12-23')
})

test('checklist and multiline notes round trip without modifying existing meeting text', () => {
  const notes = 'Decisions\n\n- Keep the release date.\n- [ ] Confirm owners\n'
  const topics = [
    { title: 'Career goals', done: true },
    { title: 'Next milestone', done: false },
  ]
  assert.deepEqual(readAgenda(notes), { topics: [], notes })
  assert.deepEqual(readAgenda(meetingBody(topics, notes)), { topics, notes })
  assert.equal(meetingBody([], notes), notes)
  const custom = '## Agenda\nRegular paragraph\n## Notes\nMixed format'
  assert.deepEqual(readAgenda(custom), { topics: [], notes: custom })
})
