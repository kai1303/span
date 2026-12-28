import assert from 'node:assert/strict'
import test from 'node:test'
import { item, proof } from './graph-retrieval-fixture.mjs'
import { outcomes, checkActions } from '../src/domains/workspace/actionOutcomes.ts'
import { followupKey, followupId } from '../src/domains/workspace/recommendations.ts'
import { notifications, receipts } from '../src/domains/workspace/notifications.ts'
import { knowledgeMap } from '../src/domains/workspace/knowledgeMap.ts'
import { knowledgeQuality } from '../src/domains/workspace/qualityChecks.ts'

const today = '2026-12-27'
const now = Date.parse(today + 'T10:00')
const date = { key: 'Risk/a', field: 'target', record: 'r', at: 10, id: 1, updated: 4 }
const risk = item('risk', 'r', 'Cutover', { target: today, status: 'In Progress', updated: 4 })
const status = (items, history, checks) => outcomes(items, history, today, now, checks)[0]
const checked = { matches: new Map(), claims: [], timelineMissing: false, unavailable: false }
test('Moving a date monitors work until due and follows up until completion', () => {
  for (const kind of ['commitment', 'risk']) {
    const row = { ...risk, kind }
    assert.equal(status([{ ...row, target: '2026-12-28' }], [date]).state, 'Monitoring')
    assert.equal(status([row], [date]).state, 'Follow up')
    assert.equal(status([{ ...row, status: 'Completed' }], [date]).state, 'Resolved')
    assert.equal(status([], [date]).state, 'Unverified')
    assert.equal(status([{ ...row, updated: 5 }], [date]).canUndo, false)
  }
})
test('A booked review defers follow-up until its end, never proving delivery', () => {
  const meeting = item('meeting', 'm', 'Check in', {
    sourceId: 'r',
    start: today,
    time: '09:55',
    minutes: 15,
    status: 'Planned',
  })
  const created = { ...date, field: 'created', after: 'meeting', record: 'm', at: 11, id: 2 }
  const states = (rows, time) => outcomes(rows, [date, created], today, time).map((a) => a.state)
  assert.deepEqual(states([risk, meeting], now), ['Monitoring', 'Monitoring'])
  assert.deepEqual(states([risk, meeting], now + 600000), ['Follow up', 'Follow up'])
  assert.deepEqual(states([{ ...risk, status: 'Completed' }, meeting], now), ['Resolved', 'Resolved'])
  assert.equal(status([meeting], [created]).state, 'Unverified')
})
test('Owner and decision checks can reopen after a later edit', () => {
  const row = item('project', 'r', 'Migration', { owner: 'p' })
  const assigned = { ...date, field: 'owner', after: 'p' }
  const owner = item('person', 'p', 'Maya')
  assert.equal(status([row, owner], [assigned]).state, 'Resolved')
  assert.equal(status([row, owner], [assigned]).ownerName, 'Maya')
  assert.equal(status([{ ...row, owner: '' }, owner], [assigned]).state, 'Follow up')
  const decision = item('decision', 'r', 'Cancel launch', { status: 'Canceled' })
  const canceled = { ...date, field: 'status' }
  assert.equal(status([decision], [canceled]).state, 'Unverified')
  assert.equal(status([decision], [canceled], checked).state, 'Resolved')
  assert.equal(status([{ ...decision, status: 'Completed' }], [canceled], checked).state, 'Follow up')
})
test('A closed registered risk still needs a blocker check', () => {
  const created = { ...date, field: 'created', after: 'risk' }
  const rows = [{ ...risk, status: 'Completed' }]
  assert.equal(status(rows, [created], { ...checked, timelineMissing: true }).state, 'Unverified')
  assert.equal(
    status(rows, [created], { ...checked, matches: new Map([[created.key, {}]]) }).state,
    'Follow up',
  )
  assert.equal(status(rows, [created], checked).state, 'Resolved')
})
test('The last active action wins, and undo restores earlier monitoring', () => {
  const later = { ...date, id: 2, at: 11 }
  const states = (action) => outcomes([risk], [date, action], today, now).map((a) => a.state)
  assert.deepEqual(states(later), ['Follow up', 'Superseded'])
  assert.deepEqual(states({ ...later, undone: 12 }), ['Undone', 'Follow up'])
})
test('Dismissing one claim leaves other evidence in the conflict check', async (t) => {
  const claim = proof('remaining', 'Platform Team', 'team', 'is part of', 'Product', 'department', {
    conflict: true,
    approved: false,
    definition: { status: 'certified', builtin: 'partOf' },
  })
  const finding = knowledgeQuality(knowledgeMap([], [claim]), [claim], today).issues.find(
    (f) => f.check === 'Conflicts',
  )
  const key = 'Conflicts/' + (await followupId(followupKey(finding))).slice(0, 32)
  const receipt = { ...date, key, record: 'dismissed', field: 'claim' }
  let claims = [claim]
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ version: 42, knowledge: { claims, actions: [receipt] } }),
  )
  const verify = async () =>
    checkActions(
      '/personal',
      [],
      [],
      today,
      { claims: [], changes: [], missing: [] },
      new AbortController().signal,
    )
  const result = status([], [], await verify())
  assert.equal(result.state, 'Follow up')
  assert.equal(result.syncVersion, 42)
  assert.equal(result.canUndo, true)
  claims = []
  const checks = await verify()
  assert.equal(status([], [], checks).state, 'Resolved')
  assert.equal(status([], [], { ...checks, unavailable: true }).state, 'Unverified')
  assert.equal(status([], [], { ...checks, claims: [{ ...receipt, record: null }] }).canUndo, false)
})
test('A comparison alone does not resolve duplicates', async () => {
  const rows = [item('project', 'p', 'Mobile App'), item('project', 'q', 'Mobile-App')]
  const f = knowledgeQuality(knowledgeMap(rows, []), [], today).issues.find((f) => f.check === 'Duplicates')
  const key = 'Duplicates/' + (await followupId(followupKey(f))).slice(0, 32)
  const a = { ...date, field: 'comparison', record: '', key }
  const checks = await checkActions(
    '/example',
    rows,
    [a],
    today,
    { claims: [], changes: [], missing: [] },
    new AbortController().signal,
  )
  assert.equal(status(rows, [a], checks).state, 'Follow up')
  assert.equal(status(rows, [a], checks).canUndo, false)
})
test('Follow-ups alone reach the daily Inbox and respect snooze and dismissal', () => {
  const inbox = (reads) => notifications([], today, reads, now, [], 1)
  const rows = inbox()
  assert.equal(rows[0].label, '1 follow-up')
  assert.equal(inbox(receipts(rows, { snoozedUntil: now + 10 }))[0].unread, false)
  assert.deepEqual(inbox(receipts(rows, 'dismissed')), [])
})
