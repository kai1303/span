import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { hasNewNotification, notifications, receipts, unreadReceipts } from '../src/domains/workspace/notifications.ts'

const today = '2026-12-27'
const record = (kind, id, fields = {}) => ({ ...draftItem(kind), id, updated: 10, ...fields })
const due = record('issue', 'task', { target: today })

test('notifications follow actionable Home items and exclude resolved and unsubscribed work', () => {
  const items = [
    due,
    record('meeting', 'prep', { start: today, category: '1:1' }),
    record('decision', 'review'),
    record('risk', 'high', { health: 'High' }),
    record('commitment', 'late', { target: '2026-12-25' }),
    record('issue', 'soon', { target: '2026-12-29' }),
    record('issue', 'later', { target: '2026-12-30' }),
    { ...due, id: 'muted', watching: false },
    { ...due, id: 'done', status: 'Completed' },
    { ...due, id: 'cancel', status: 'Canceled' },
    record('meeting', 'ready', { start: today, category: '1:1', body: 'Agenda' }),
    record('project', 'source', { status: 'Completed' }),
    record('risk', 'resolved', { health: 'High', sourceId: 'source', category: 'Dependency' }),
  ]
  const rows = notifications(items, today)
  assert.deepEqual(
    rows.map(({ r }) => r.id),
    ['late', 'high', 'review', 'prep', 'task', 'soon'],
  )
  assert.ok(rows.every((row) => row.unread))
  assert.deepEqual(notifications([], today), [])
})

test('reading one or all does not suppress changed records or the next deadline stage', () => {
  const items = [due, record('decision', 'review')]
  const rows = notifications(items, today)
  const one = unreadReceipts([rows[0]])
  const after = notifications(items, today, one)
  assert.deepEqual(
    after.map(({ unread }) => unread),
    [false, true],
  )
  const all = { ...one, ...unreadReceipts(after) }
  assert.deepEqual(unreadReceipts(notifications(items, today, all)), {})
  assert.equal(notifications([{ ...due, updated: 11 }], today, all)[0].unread, true)
  const overdue = notifications([due], '2026-12-28', all)
  assert.equal(overdue[0].unread, true)
  assert.equal(notifications([due], '2026-12-29', unreadReceipts(overdue))[0].unread, false)
  const soon = unreadReceipts(notifications([due], '2026-12-26'))
  assert.equal(notifications([due], today, soon)[0].unread, true)
})

test('notification sounds distinguish fresh alerts from reloads, autosaves and manual actions', () => {
  const rows = notifications([due], today)
  assert.equal(hasNewNotification(undefined, rows), false)
  assert.equal(hasNewNotification([], rows), true)
  assert.equal(hasNewNotification(rows, rows), false)
  const edit = notifications([{ ...due, updated: 11 }], today)
  assert.equal(hasNewNotification(rows, edit), false)
  assert.equal(hasNewNotification(rows, notifications([due], '2026-12-28')), true)
  const read = notifications([due], today, receipts(rows))
  assert.equal(hasNewNotification(rows, read), false)
  assert.equal(hasNewNotification(read, edit), true)
  const manual = receipts(rows, 'unread')
  assert.equal(hasNewNotification(read, rows, manual), false)
  assert.equal(hasNewNotification([], rows, manual), false)
  assert.equal(hasNewNotification([], edit, manual), true)
  const saved = receipts(rows, { snoozedUntil: 200 })
  const sleeping = notifications([due], today, saved, 100)
  const awake = notifications([due], today, saved, 200)
  assert.equal(hasNewNotification(rows, sleeping, saved), false)
  assert.equal(hasNewNotification(sleeping, rows, manual), false)
  assert.equal(hasNewNotification(sleeping, awake, saved), true)
  assert.equal(hasNewNotification(awake, awake, saved), false)
})
