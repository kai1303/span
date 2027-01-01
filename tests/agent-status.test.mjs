import test from 'node:test'
import assert from 'node:assert/strict'
import { agentStatus, chatLabel, completion, markRead } from '../src/design-system/corner/chatStatus.ts'

const waiting = { id: 'one', messages: [{ pending: true }] }
const ready = { id: 'two', messages: [{ reply: 'Done' }], unread: 'ready' }
const failed = { id: 'three', messages: [{ error: 'Timeout' }], unread: 'failed' }

test('a minimized request reports background progress through completion', () => {
  assert.equal(agentStatus([waiting], 'one'), undefined)
  assert.equal(agentStatus([waiting]).state, 'working')
  assert.equal(completion({ pending: true, reply: 'partial' }, false), undefined)
  assert.equal(completion({ reply: 'Done' }, false), 'ready')
  assert.equal(completion({ error: 'Timeout' }, false), 'failed')
  assert.equal(completion({ reply: 'Partial', error: 'Stopped' }, true), undefined)
  assert.equal(completion({ reply: '' }, false), undefined)
})
test('only opening the matching conversation clears its unread state', () => {
  const all = [waiting, ready, failed]
  const status = agentStatus(all)
  assert.equal(status.count, 2)
  assert.equal(status.state, 'failed')
  assert.equal(status.target, 'three')
  assert.equal(agentStatus(all, 'three').target, 'two')
  const seen = markRead(all, 'three')
  assert.equal(agentStatus(seen).count, 1)
  assert.equal(agentStatus(seen).state, 'ready')
  assert.equal(agentStatus(markRead(seen, 'two'), 'one'), undefined)
  assert.equal(agentStatus(all).count, 2)
})
test('each history row identifies its own status', () => {
  assert.match(chatLabel(waiting), /Working/)
  assert.equal(chatLabel(ready), '')
  assert.match(chatLabel(failed), /Failed/)
  assert.equal(chatLabel(markRead([ready], 'two')[0]), '')
})
test('unopened history counts toward the badge and a stale receipt cannot clear a newer reply', () => {
  const stored = { id: 'stored', title: 'First question', unread: 'ready' }
  const live = { ...ready, unreadTurn: 'new' }
  assert.equal(agentStatus([stored, live, waiting]).count, 2)
  assert.equal(agentStatus([stored, waiting]).target, stored.id)
  assert.equal(agentStatus([{ ...stored, unread: undefined }]), undefined)
  assert.equal(markRead([live], live.id, 'previous')[0].unread, 'ready')
  assert.equal(markRead([live], live.id, 'new')[0].unread, undefined)
})
