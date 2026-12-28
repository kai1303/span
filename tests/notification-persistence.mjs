import assert from 'node:assert/strict'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { draftItem } from '../src/workspace.ts'
import { notifications, unreadReceipts } from '../src/domains/workspace/notifications.ts'

const today = '2026-12-27'
const due = { ...draftItem('issue'), id: 'task', target: today }
await isolatedWorkspace(async (restart) => {
  const root = 'http://127.0.0.1:5188/api/v1/workspaces/'
  const personal = root + 'personal'
  const saved = await fetch(personal + '/tasks', {
    method: 'POST',
    headers: { 'If-Match': '"0"', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...due, title: 'Test reminder' }),
  })
  assert.equal(saved.status, 201)
  const task = await saved.json()
  const receipts = unreadReceipts(notifications([task], today))
  const patch = (revision, body = receipts) =>
    fetch(personal + '/notification-reads', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...(revision && { 'If-Match': revision }) },
      body: JSON.stringify(body),
    })
  assert.equal((await patch()).status, 428)
  assert.equal((await patch('"0"')).status, 412)
  const confirmed = await patch('"1"')
  assert.equal(confirmed.status, 200)
  assert.equal(confirmed.headers.get('etag'), '"2"')
  assert.deepEqual(await confirmed.json(), receipts)
  assert.equal((await patch('"2"')).headers.get('etag'), '"2"')
  await restart()
  const { data } = await (await fetch(personal)).json()
  assert.deepEqual(data.items, [task])
  assert.deepEqual(data.notificationReads, receipts)
  assert.deepEqual((await (await fetch(root + 'example')).json()).data.notificationReads, {})
  let revision = 2
  for (const state of ['unread', { snoozedUntil: Date.now() + 60000 }, 'dismissed']) {
    const change = { task: { ...receipts.task, state } }
    const response = await patch('"' + revision + '"', change)
    assert.deepEqual(await response.json(), change)
    revision++
    await restart()
    const snapshot = await (await fetch(personal)).json()
    assert.equal(snapshot.revision, revision)
    assert.deepEqual(snapshot.data.notificationReads, change)
    assert.deepEqual(snapshot.data.items, [task])
  }
  const removed = await fetch(personal + '/tasks/task', {
    method: 'DELETE',
    headers: { 'If-Match': '"' + revision + '"' },
  })
  assert.equal(removed.status, 204)
  assert.deepEqual((await (await fetch(personal)).json()).data.notificationReads, {})
})
