import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { prepareConversation } from '../src/domains/people/domain.ts'

const now = new Date('2026-12-16T10:00')
const session = (time, status = 'Planned', who = 'a') => ({
  ...draftItem('meeting'),
  time,
  status,
  category: '1:1',
  people: [who],
  start: '2026-12-16',
  minutes: 30,
})
test('prepare a 1:1 with the last completed conversation and the current or next session', () => {
  const meetings = [
    session('09:00', 'Completed'),
    session('11:00'),
    session('09:30'),
    session('09:40', 'Canceled'),
    session('09:55', 'Planned', 'b'),
    session('10:00'),
    session('08:30', 'Completed'),
  ]
  const prep = prepareConversation(meetings, 'a', now)
  assert.equal(prep.next.time, '10:00')
  assert.equal(prep.previous.time, '09:00')
  assert.equal(prepareConversation(meetings, 'a', new Date('2026-12-16T10:30')).next.time, '11:00')
})
test('preparation includes assigned tasks and related commitments, excluding completed and unrelated work', () => {
  const records = [
    { ...draftItem('issue'), owner: 'a' },
    { ...draftItem('commitment'), people: ['a'], target: '2026-12-17' },
    { ...draftItem('issue'), owner: 'a', status: 'Completed' },
    { ...draftItem('growth'), people: ['a'] },
    { ...draftItem('growth'), people: ['b'] },
  ]
  const prep = prepareConversation(records, 'a', now)
  assert.deepEqual(prep.actions, [records[1], records[0]])
  assert.deepEqual(prep.growth, [records[3]])
})
import { suggestCheckIn, validate } from '../src/domains/people/domain.ts'
test('monthly check-ins clip to the end of February in leap years', () => {
  const person = { ...draftItem('person'), id: 'a', cadence: 'Monthly' }
  const prior = { ...session('09:00', 'Completed'), start: '2024-01-31' }
  assert.equal(suggestCheckIn([prior], person, '2024-02-01'), '2024-02-29')
  assert.equal(suggestCheckIn([prior], person, '2024-03-01'), '2024-03-01')
})
test('1:1s support a stakeholder but private growth notes require a team member', () => {
  const people = [
    { ...draftItem('stakeholder'), id: 'a' },
    { ...draftItem('person'), id: 'b' },
  ]
  assert.doesNotThrow(() => validate(session('10:00'), people))
  assert.throws(() => validate({ ...session('10:00'), people: ['a', 'b'] }, people))
  assert.throws(() => validate({ ...draftItem('growth'), people: ['a'] }, people))
  assert.doesNotThrow(() => validate({ ...draftItem('growth'), people: ['b'] }, people))
})
