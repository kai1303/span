import test from 'node:test'
import assert from 'node:assert/strict'
import { filterStakeholders, initial, stakeholderDirectory } from '../src/domains/stakeholders/directory.ts'
import {
  decisionIndex,
  decisionMatches,
  decisionQueue,
  decisionTabs,
  decisionLog,
  initial as decisionFilters,
  recordOutcome,
} from '../src/domains/stakeholders/decisions/decisions.ts'
import { draftItem, emptyWorkspace, saveItem } from '../src/workspace.ts'
import {
  mapStakeholders,
  engagement,
  pendingReview,
  commitmentsFor,
  validate,
} from '../src/domains/stakeholders/domain.ts'

const today = '2026-12-26'
test('incomplete stakeholder assessments remain outside the four engagement groups', () => {
  const ranked = { ...draftItem('stakeholder'), power: 'High', interest: 'Low' }
  const unranked = { ...draftItem('stakeholder'), power: 'Low' }
  const { groups, unmapped } = mapStakeholders([ranked, unranked, draftItem('person')])
  assert.equal(engagement('High', 'Low'), 'Keep satisfied')
  assert.equal(engagement('Low', 'High'), 'Keep informed')
  assert.deepEqual(
    groups.flatMap((g) => g.people),
    [ranked],
  )
  assert.deepEqual(unmapped, [unranked])
})
test('pending commitments use calendar dates, ignore closed items and include links or owners once', () => {
  const a = { ...draftItem('commitment'), people: ['x'], owner: 'x', target: '2026-12-25' }
  const b = { ...draftItem('decision'), owner: 'x', target: today }
  const c = { ...draftItem('commitment'), people: ['y'] }
  const items = [b, c, a, { ...a, status: 'Completed' }, { ...b, status: 'Canceled' }, draftItem('issue')]
  assert.deepEqual(commitmentsFor(items, 'x', today).open, [a, b])
  const pending = pendingReview(items, today)
  assert.deepEqual(pending.overdue, [a])
  assert.deepEqual(pending.dueToday, [b])
  assert.deepEqual(pending.withoutOwner, [c])
})
test('a completed decision records the outcome or rationale', () => {
  const decision = { ...draftItem('decision'), status: 'Completed' }
  assert.throws(() => validate(decision, []), /outcome/)
  assert.doesNotThrow(() => validate({ ...decision, rationale: 'Protect release quality' }, []))
})

const now = new Date(today + 'T10:00')
const aria = {
  ...draftItem('stakeholder'),
  id: 'aria',
  title: 'Aria Park',
  role: 'Product lead',
  communication: 'Weekly launch update',
  power: 'High',
  interest: 'High',
}
const sam = { ...draftItem('stakeholder'), id: 'sam', title: 'Sam Lee', role: 'Product manager' }
const jo = { ...draftItem('stakeholder'), id: 'jo', title: 'Jo', power: 'Low', interest: 'Low' }
const overdue = {
  ...draftItem('commitment'),
  title: 'Send forecast',
  target: '2026-12-25',
  owner: 'aria',
  people: ['aria'],
}
const decision = { ...draftItem('decision'), target: today, people: ['aria', 'sam'] }
const records = [
  sam,
  aria,
  jo,
  overdue,
  decision,
  { ...overdue, id: 'old', status: 'Completed', people: ['jo'] },
  { ...decision, id: 'closed', status: 'Canceled', people: ['jo'] },
]

test('attention counts distinct stakeholders across overlapping open deadlines', () => {
  const directory = stakeholderDirectory(records, today, now)
  const result = filterStakeholders(directory, { ...initial, scope: 'attention' })
  assert.deepEqual(result.visible, [aria, sam])
  assert.deepEqual(
    result.tabs.map((t) => t.count),
    [3, 2, 1, 2],
  )
  assert.deepEqual(directory.details.get('aria').overdue, [overdue])
  assert.deepEqual(mapStakeholders(result.visible).unmapped, [sam])
})

test('search and engagement constrain every count and both layouts', () => {
  const directory = stakeholderDirectory(records, today, now)
  const find = (patch) => filterStakeholders(directory, { ...initial, ...patch })
  for (const query of ['  ARIA  ', 'Product lead', 'launch update', 'forecast', 'Manage closely']) {
    const result = find({ query })
    assert.deepEqual(result.visible, [aria])
    assert.deepEqual(mapStakeholders(result.visible).groups[0].people, [aria])
    assert.deepEqual(
      result.tabs.map((t) => t.count),
      [1, 1, 1, 1],
    )
  }
  const filters = { query: 'product', group: 'Unassessed', scope: 'overdue' }
  assert.deepEqual(find(filters).visible, [])
  assert.deepEqual(
    find(filters).tabs.map((t) => t.count),
    [1, 1, 0, 1],
  )
  assert.deepEqual(find({ ...filters, scope: 'today' }).visible, [sam])
  assert.deepEqual(
    find({ query: 'engineering' }).tabs.map((t) => t.count),
    [0, 0, 0, 0],
  )
  assert.deepEqual(find(initial).visible, [aria, jo, sam])
})

test('next check-in excludes finished, canceled and unrelated meetings', () => {
  const meeting = {
    ...draftItem('meeting'),
    category: '1:1',
    start: today,
    time: '11:00',
    minutes: 30,
    people: ['aria'],
  }
  const directory = stakeholderDirectory(
    [
      aria,
      sam,
      meeting,
      { ...meeting, id: 'past', time: '09:00' },
      { ...meeting, id: 'canceled', time: '10:15', status: 'Canceled' },
      { ...meeting, id: 'review', time: '10:30', category: 'Review' },
    ],
    today,
    now,
  )
  assert.equal(directory.details.get('aria').next, meeting)
  assert.equal(directory.details.get('sam').next, undefined)
})

const project = { ...draftItem('project'), title: 'Payment migration' }
const rollout = {
  ...draftItem('decision'),
  title: 'Approve rollout',
  body: 'Try 5% of traffic',
  owner: 'aria',
  people: ['sam'],
  projectId: project.id,
  target: today,
  status: 'In Progress',
}
const followUp = { ...draftItem('issue'), title: 'Watch failures', sourceId: rollout.id }
const late = { ...draftItem('decision'), title: 'Select provider', target: '2026-12-25' }
const closed = {
  ...draftItem('decision'),
  status: 'Completed',
  target: '2026-12-22',
  completedAt: 100,
  updated: 300,
  rationale: 'Reduce latency',
}
const canceled = { ...draftItem('decision'), status: 'Canceled', target: today }
const register = decisionIndex(
  [aria, sam, project, rollout, late, closed, canceled, followUp, overdue],
  today,
)

test('decision search combines linked names, rationale and follow-ups with exact filters', () => {
  const find = (patch, log = false) =>
    decisionMatches(register, { ...decisionFilters, ...patch }, log).matches
  for (const query of ['aria PARK', 'payment migration', 'sam lee', '5% of traffic', 'watch failures']) {
    assert.deepEqual(find({ query, project: project.id, owner: aria.id, status: 'In Progress' }), [rollout])
  }
  assert.deepEqual(find({ query: '  latency  ' }), [closed])
  assert.deepEqual(find({ query: 'aria', project: '-' }), [])
  assert.deepEqual(find({ query: 'aria', owner: '-' }), [])
  assert.deepEqual(find({ query: 'aria', status: 'Completed' }), [])
  assert.deepEqual(
    decisionTabs(find({ query: 'Engineering' }), today).map((tab) => tab.count),
    [0, 0, 0, 0, 0],
  )
  assert.deepEqual(register.details.get(rollout.id).followUps, [followUp])
})

test('decision review counts match every filtered queue and skip closed work for urgency', () => {
  const rows = register.ordered
  assert.deepEqual(
    decisionTabs(rows, today).map((tab) => tab.count),
    [4, 2, 1, 1, 1],
  )
  assert.deepEqual(decisionQueue(rows, today, 'overdue'), [late])
  assert.deepEqual(decisionQueue(rows, today, 'withoutOwner'), [late])
  const { matches } = decisionMatches(register, { ...decisionFilters, owner: 'aria' }, false)
  assert.deepEqual(decisionQueue(matches, today, 'overdue'), [])
  for (const { key, count } of decisionTabs(matches, today)) {
    assert.equal(decisionQueue(matches, today, key).length, count)
  }
})

test('decision log uses completion dates, honors search and excludes canceled work', () => {
  const recent = { ...closed, id: 'recent', completedAt: 200, updated: 220 }
  assert.deepEqual(decisionLog([closed, canceled, rollout, recent]), [recent, closed])
  const filters = { ...decisionFilters, status: 'In Progress', query: 'latency' }
  assert.deepEqual(decisionMatches(register, filters, true).matches, [closed])
  assert.deepEqual(decisionMatches(register, { ...filters, query: 'aria' }, true).matches, [])
})

test('recording an outcome keeps the proposal, links and completion history', () => {
  assert.throws(() => recordOutcome(rollout, '  '), /outcome/)
  const completed = recordOutcome(rollout, '  Approved after review. ')
  assert.equal(completed.rationale, 'Approved after review.')
  assert.equal(completed.body, rollout.body)
  assert.equal(rollout.status, 'In Progress')
  validate(completed, [aria])
  const saved = saveItem({ ...emptyWorkspace, items: [rollout, project, aria, followUp] }, completed)
  const [entry] = decisionLog(saved.items)
  assert.ok(entry.completedAt)
  assert.equal(entry.projectId, project.id)
  assert.deepEqual(decisionIndex(saved.items, today).details.get(entry.id).followUps, [followUp])
})
