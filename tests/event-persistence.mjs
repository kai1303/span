import assert from 'node:assert/strict'
import { isolatedWorkspace } from './rest-fixture.mjs'
import { validate } from '../src/domains/validate.ts'
import { calendarEvents } from '../src/domains/workspace/calendarEvents.ts'
import { contextRecord, followUp, initialDraft } from '../src/domains/workspace/eventModel.ts'

function meeting(day, title) {
  const row = {
    calendar: 'test',
    key: 'event',
    contextId: 'meeting-context-' + '1'.repeat(64),
    event: { title, start: day + 'T10:00:00', end: day + 'T11:00:00', busy: true, all_day: false },
  }
  return [...calendarEvents([row], day).values()][0]
}

await isolatedWorkspace(async (restart) => {
  let tag
  async function request(path = '', body) {
    const result = await fetch(
      'http://127.0.0.1:5188/api/v1/workspaces/personal' + path,
      body
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'If-Match': tag },
            body: JSON.stringify(body),
          }
        : {},
    )
    const data = await result.json()
    assert.equal(result.status, body ? 201 : 200, JSON.stringify(data))
    tag = result.headers.get('etag')
    return data
  }
  assert.equal((await request()).revision, 0)
  const first = meeting('2026-12-14', 'Review')
  const draft = { topics: [{ title: 'Review plan', done: true }], notes: 'Private note', projectId: '' }
  const context = contextRecord(first, undefined, draft)
  validate(context, [])
  const doc = await request('/documents', context)
  const task = followUp('Send summary', doc)
  validate(task, [doc])
  await request('/tasks', task)
  await restart()
  const refreshed = meeting('2026-12-15', 'Rescheduled')
  assert.notEqual(first.id, refreshed.id)
  const {
    data: { items },
  } = await request()
  assert.equal(items.length, 2)
  const saved = items.find((i) => i.id === refreshed.contextId)
  assert.deepEqual(initialDraft(saved), draft)
  assert.equal(items.find((i) => i.kind === 'issue').sourceId, saved.id)
  assert.equal(contextRecord(refreshed, saved, draft).id, doc.id)
  console.log('Preparation, notes and task links recovered after API restart and simulated reschedule.')
})
