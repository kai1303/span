import test from 'node:test'
import assert from 'node:assert/strict'
import { preparationPath } from '../src/domains/people/domain.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { draftItem } from '../src/workspace.ts'
import { teamRoster, matchesMember } from '../src/domains/people/roster.ts'

const now = new Date('2026-12-16T09:40')
const row = (kind, id, fields = {}) => ({ ...draftItem(kind), id, title: id, status: 'Planned', ...fields })
const people = [
  row('person', 'Zoe'),
  row('stakeholder', 'Sam'),
  row('person', 'Ari', { role: 'Staff engineer' }),
]

test('the roster includes team members only, sorted by name with owned, active projects', () => {
  const members = teamRoster(
    [
      ...people,
      row('project', 'Payments', { owner: 'Ari', people: ['Ari', 'Zoe'] }),
      row('project', 'Retired', { owner: 'Zoe', status: 'Completed' }),
    ],
    now,
  )
  assert.deepEqual(
    members.map(({ person }) => person.title),
    ['Ari', 'Zoe'],
  )
  assert.deepEqual(
    members.map(({ owned }) => owned.length),
    [1, 0],
  )
  for (const q of ['ari', ' STAFF ', 'paym']) assert.ok(matchesMember(members[0], q))
  assert.equal(matchesMember(members[1], 'Payments'), false)
  assert.deepEqual(teamRoster([], now), [])
})

test('assigned work counts once, shared unassigned work counts for each participant', () => {
  const members = teamRoster(
    [
      ...people,
      row('issue', 'task', { owner: 'Ari', people: ['Ari', 'Zoe'] }),
      row('commitment', 'promise', { people: ['Zoe', 'Ari'] }),
      row('issue', 'old', { owner: 'Ari', status: 'Completed' }),
      row('issue', 'canceled', { owner: 'Zoe', status: 'Canceled' }),
      row('growth', 'goal', { people: ['Zoe'] }),
    ],
    now,
  )
  assert.deepEqual(
    members.map(({ work }) => work.map((r) => r.id)),
    [['task', 'promise'], ['promise']],
  )
  assert.deepEqual(
    members.map(({ goals }) => goals.length),
    [0, 1],
  )
})

test('next session follows the supplied workspace clock and the actual participant', () => {
  const session = (time, fields = {}) =>
    row('meeting', time, {
      start: '2026-12-16',
      time,
      minutes: 30,
      category: '1:1',
      people: ['Ari'],
      ...fields,
    })
  const items = [
    ...people,
    session('09:00'),
    session('09:20', { status: 'Canceled' }),
    session('09:45', { category: 'Review' }),
    session('11:00'),
  ]
  assert.deepEqual(
    teamRoster(items, now).map((m) => m.next?.time),
    ['11:00', undefined],
  )
  assert.equal(teamRoster(items, new Date('2026-12-16T11:30'))[0].next, undefined)
})

test('1:1 preparation links select a member without opening meeting details', () => {
  const { page, id } = readRoute('#/' + preparationPath('member_7'))
  assert.equal(page.key, 'team')
  assert.equal(id, 'member_7')
  assert.equal(page.memberTab, 'one-on-ones')
  assert.equal(readRoute('#/one-on-ones/meeting-1').id, 'meeting-1')
  assert.equal(readRoute('#/team/member_7').id, 'member_7')
  assert.equal(readRoute('#/team').page.memberTab, undefined)
})

test('work metrics use local days, owner precedence and a 30-day window including today', () => {
  const done = (id, day, fields = {}) =>
    row('issue', id, {
      owner: 'Ari',
      status: 'Completed',
      completedAt: new Date(day).getTime(),
      ...fields,
    })
  const [ari, zoe] = teamRoster(
    [
      ...people,
      row('issue', 'late', { owner: 'Ari', target: '2026-12-15' }),
      row('issue', 'today', { owner: 'Ari', target: '2026-12-16' }),
      row('issue', 'canceled', { owner: 'Ari', target: '2026-12-15', status: 'Canceled' }),
      done('first', '2026-11-17T00:00', { people: ['Zoe'] }),
      done('before', '2026-11-16T23:59'),
      done('future', '2026-12-17T00:00'),
      done('shared', '2026-12-16T08:12', { kind: 'commitment', owner: '', people: ['Ari', 'Zoe'] }),
      done('project', '2026-12-16T08:45', { kind: 'project' }),
    ],
    now,
  )
  assert.deepEqual(
    ari.overdue.map((r) => r.id),
    ['late'],
  )
  assert.deepEqual(
    ari.done.map((r) => r.id),
    ['shared', 'first'],
  )
  assert.deepEqual(
    zoe.done.map((r) => r.id),
    ['shared'],
  )
})

test('days off include both endpoints and advance to the next absence', () => {
  const daysOff = [
    { start: '2026-12-14', end: '2026-12-16' },
    { start: '2027-01-01', end: '2027-01-01' },
  ]
  const [member] = teamRoster([row('person', 'Ari', { daysOff })], now)
  assert.equal(member.offToday, true)
  assert.deepEqual(member.timeOff, daysOff[0])
  const [later] = teamRoster([member.person], new Date('2026-12-17T00:01'))
  assert.equal(later.offToday, false)
  assert.deepEqual(later.timeOff, daysOff[1])
  const [after] = teamRoster([member.person], new Date('2027-01-02T00:01'))
  assert.equal(after.timeOff, undefined)
})
