import test from 'node:test'
import assert from 'node:assert/strict'
import { teamDaysOff } from '../src/domains/workspace/teamDaysOff.ts'
import { placeEvents } from '../src/design-system/calendarLayout.ts'
import { draftItem } from '../src/workspace.ts'

const person = (id, start, end = start) => ({
  ...draftItem('person'),
  id,
  title: id,
  daysOff: [{ start, end }],
})
const today = '2026-12-31'
const team = [person('Leo', '2026-12-30', '2027-01-01'), person('Maya', today)]

test('Today and focus show everyone off without consuming any meeting lanes', () => {
  for (const mode of ['Today', 'Focus time', 'Next up']) {
    const rows = teamDaysOff(team, mode, today, today)
    assert.deepEqual(
      rows.map((r) => r.personId),
      ['Leo', 'Maya'],
    )
    assert.ok(rows.every((r) => r.allDay && r.busy === false && !r.contextId))
    assert.deepEqual(placeEvents(rows), [])
  }
})

test('days off cover both endpoints, cross years and keep each person and date distinct', () => {
  for (const mode of ['Month', 'Week']) {
    const rows = teamDaysOff(team, mode, today, today)
    assert.deepEqual(
      rows.filter((r) => r.personId === 'Leo').map((r) => r.date),
      ['2026-12-30', today, '2027-01-01'],
    )
    assert.equal(new Set(rows.map((r) => r.id)).size, 4)
    assert.deepEqual(teamDaysOff(team, mode, '2027-03-15', today), [])
  }
})

test('Agenda lists each range once and retains a current absence in Upcoming', () => {
  const rows = teamDaysOff(
    [...team, person('Past', '2026-01-01'), person('Future', '2027-04-01')],
    'Agenda',
    today,
    today,
  )
  assert.equal(rows.length, 4)
  assert.equal(rows.find((r) => r.personId === 'Leo').date, today)
  assert.equal(rows.find((r) => r.personId === 'Past').date, '2026-01-01')
  assert.equal(rows.find((r) => r.personId === 'Future').date, '2027-04-01')
})

test('long ranges generate only visible days and unrelated records are ignored', () => {
  const long = person('Long', '2000-01-01', '2099-12-31')
  const items = [long, { ...long, kind: 'stakeholder' }, draftItem('person')]
  assert.equal(teamDaysOff(items, 'Month', today, today).length, 42)
  assert.equal(teamDaysOff(items, 'Week', today, today).length, 7)
})
