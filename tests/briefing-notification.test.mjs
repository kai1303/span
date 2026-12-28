import assert from 'node:assert/strict'
import test from 'node:test'
import { dailyBriefing } from '../src/domains/workspace/home/briefingSignals.ts'
import { notifications, receipts, hasNewNotification } from '../src/domains/workspace/notifications.ts'
import { defaults, inboxRows } from '../src/domains/workspace/inbox/query.ts'
import { item } from './graph-retrieval-fixture.mjs'

const day = '2026-12-31'
const tomorrow = '2027-01-01'
const commitment = item('commitment', 'work', 'Send plan', { target: '2027-01-04' })
const other = item('commitment', 'two', 'Second delivery', { target: '2027-01-06' })
const feed = (date = day, reads = {}, items = [commitment], now = 1) =>
  notifications(items, date, reads, now, dailyBriefing(items, date, [], []))

test('briefing updates in place with one silent notice, no content stored in receipts', () => {
  assert.deepEqual(feed(day, {}, []), [])
  const first = feed()
  assert.equal(first.length, 1)
  assert.equal(first[0].label, '1 commitment')
  assert.equal(hasNewNotification([], first), false)
  const read = receipts(first)
  assert.deepEqual(read, { '@briefing': { updated: Date.parse(day), reason: 'briefing' } })
  const refreshed = feed(day, read, [commitment, other])
  assert.equal(refreshed.length, 1)
  assert.equal(refreshed[0].label, '2 commitments')
  assert.equal(refreshed[0].unread, false)
  assert.equal(feed(tomorrow, read)[0].unread, true)
  const dismissed = receipts(first, 'dismissed')
  assert.deepEqual(feed(day, dismissed), [])
  assert.equal(feed(tomorrow, dismissed)[0].unread, true)
  assert.equal(feed(day, read, []).length, 0)
})
test('snooze crosses a calendar rollover, and priority, search and filters respect the briefing', () => {
  const reads = receipts(feed(), { snoozedUntil: 100 })
  const snoozed = feed(tomorrow, reads, [commitment], 99)
  const list = (rows, patch) => inboxRows(rows, [commitment], { ...defaults, ...patch }).visible
  assert.equal(list(snoozed, {}).length, 0)
  assert.equal(list(snoozed, { showSnoozed: true }).length, 1)
  const awake = feed(tomorrow, reads, [commitment], 100)
  assert.equal(awake[0].unread, true)
  assert.equal(list(awake, { query: 'daily commitment', priorityInbox: true, reason: 'briefing' }).length, 1)
  assert.equal(list(awake, { project: 'abc' }).length, 0)
  assert.equal(list(awake, { status: 'Backlog' }).length, 0)
})
test('record and briefing receipts remain independent even for the same risk', () => {
  const risk = item('risk', 'r', 'Release risk', { health: 'Critical', updated: 20 })
  const rows = feed(day, {}, [risk])
  assert.equal(rows.length, 2)
  const left = feed(day, receipts([rows[0]], 'dismissed'), [risk])
  assert.equal(left.length, 1)
  assert.equal(left[0].reason, 'risk')
  assert.equal(left[0].unread, true)
  assert.equal(hasNewNotification([], rows), true)
})
