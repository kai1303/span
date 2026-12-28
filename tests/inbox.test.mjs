import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { notifications, receipts } from '../src/domains/workspace/notifications.ts'
import { defaults, inboxRows, snoozeTime } from '../src/domains/workspace/inbox/query.ts'
import { readRoute, routeFor } from '../src/shell/navigation.ts'
import { createShortcutReader } from '../src/shell/shortcuts.ts'

const today = '2026-12-27'
const task = {
  ...draftItem('issue'),
  id: 'review',
  title: 'Check release',
  status: 'Planned',
  target: today,
  updated: 23,
  owner: 'alex',
  projectId: 'alpha',
  priority: 'High',
}
const items = [
  task,
  { ...draftItem('decision'), title: 'Select framework', id: 'decision', updated: 42 },
  { ...draftItem('project'), title: 'Checkout', id: 'alpha' },
  { ...draftItem('person'), title: 'Alex Smith', id: 'alex' },
]
const rows = notifications(items, today)
const view = (patch, source = rows, selected) =>
  inboxRows(source, items, { ...defaults, ...patch }, selected).visible.map(({ r }) => r.id)

test('Inbox has its own selection and shortcut while full pages keep canonical paths', () => {
  const { page, id } = readRoute('#/inbox/review')
  assert.equal(id, undefined)
  assert.equal(page.inboxId, 'review')
  assert.equal(routeFor(task, page), 'tasks/review')
  const read = createShortcutReader()
  assert.equal(read({ key: 'g', timeStamp: 0 }, false), undefined)
  assert.equal(read({ key: 'i', timeStamp: 100 }, false), 'inbox')
  read({ key: 'g', timeStamp: 150 }, false)
  assert.equal(read({ key: 'i', timeStamp: 160 }, true), undefined)
})

test('priority, search, project and owner filters intersect without reordering the bell', () => {
  assert.deepEqual(view({}), ['decision', 'review'])
  assert.deepEqual(view({ oldest: true }), ['review', 'decision'])
  assert.deepEqual(view({ priorityInbox: true }), ['review'])
  assert.deepEqual(view({ priorityInbox: true, other: true }), ['decision'])
  assert.deepEqual(
    view({
      query: 'TASK-REVIEW Checkout Smith',
      reason: 'today',
      owner: 'alex',
      project: 'alpha',
      priority: 'High',
      status: 'Planned',
    }),
    ['review'],
  )
  assert.deepEqual(view({ owner: 'alex', reason: 'decision' }), [])
  assert.deepEqual(
    rows.map((row) => row.r.id),
    ['decision', 'review'],
  )
})

test('unread filtering keeps the open record visible until the next selection', () => {
  const read = notifications(items, today, receipts(rows.filter((row) => row.r.id === 'decision')))
  assert.deepEqual(view({ unreadOnly: true }, read), ['review'])
  assert.deepEqual(view({ unreadOnly: true }, read, 'decision'), ['decision', 'review'])
  assert.deepEqual(view({ unreadFirst: true }, read), ['review', 'decision'])
  const pinned = inboxRows(read, items, { ...defaults, unreadFirst: true }, 'decision', true)
  assert.equal(pinned.visible[0].r.id, 'decision')
  assert.deepEqual(view({ unreadOnly: true }, notifications(items, today, receipts(rows, 'unread'))), [
    'decision',
    'review',
  ])
})

test('snoozes cross midnight and wake unread at the requested local time', () => {
  const now = new Date(2026, 11, 27, 23, 15)
  const until = snoozeTime(now, 'tomorrow')
  assert.equal(until, new Date(2026, 11, 28, 9).getTime())
  assert.equal(snoozeTime(now, 'hour') - now.getTime(), 3600000)
  assert.equal(snoozeTime(now, 'week'), new Date(2027, 0, 3, 9).getTime())
  const changes = receipts(notifications([task], today), { snoozedUntil: until })
  const hidden = notifications([task], '2026-12-28', changes, until - 1)
  assert.equal(hidden[0].unread, false)
  assert.deepEqual(view({}, hidden), [])
  assert.deepEqual(view({ showSnoozed: true }, hidden), ['review'])
  const awake = notifications([task], '2026-12-28', changes, until)
  assert.equal(awake[0].unread, true)
  assert.equal(awake[0].snoozedUntil, 0)
})

test('dismissing one alert leaves its record and later deadline stages intact', () => {
  const dismissed = receipts(notifications([task], today), 'dismissed')
  assert.deepEqual(view({}, notifications(items, today, dismissed)), ['decision'])
  assert.equal(notifications([task], '2026-12-28', dismissed)[0].unread, true)
  assert.equal(notifications([{ ...task, updated: 26 }], today, dismissed)[0].unread, true)
})
