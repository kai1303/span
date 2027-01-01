import test from 'node:test'
import assert from 'node:assert/strict'
import { TextSelection } from '@tiptap/pm/state'
import {
  messageState,
  readMessage,
  insertMention,
  removeReference,
  mentionQuery,
  matchingMentions,
} from '../src/design-system/corner/mentions.ts'
import { composeMessage } from '../src/design-system/corner/agent.ts'

const person = { id: 'person-1', title: 'Maya Chen', mention: 'Maya Chen', href: '#/team/member' }
const task = { id: 'ENG-5', title: 'CSV export' }
test('mentions use the caret and ignore literal emails', () => {
  assert.equal(mentionQuery(messageState({ text: 'me@example.com' })), undefined)
  const state = messageState({ text: 'Ask @ma about exports' })
  const selected = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 7)))
  const range = mentionQuery(selected)
  assert.deepEqual(range, { from: 4, to: 7, query: 'ma' })
  const changed = selected.apply(insertMention(selected, person, range))
  assert.equal(changed.doc.textContent, 'Ask @Maya Chen about exports')
  assert.equal(changed.selection.from, 6)
  assert.equal(mentionQuery(changed), undefined)
  assert.equal(changed.doc.child(1).nodeSize, 1)
})
test('ticket pills keep the @ reference and delete with their separator in either direction', () => {
  const state = messageState({ text: 'Fix @eng' })
  const chosen = state.apply(insertMention(state, { ...task, reference: 'ticket' }, mentionQuery(state)))
  const draft = readMessage(chosen.doc)
  assert.equal(draft.text, 'Fix @ENG-5 ')
  assert.equal(draft.parts[1].reference, 'ticket')
  assert.ok(messageState(draft).doc.eq(chosen.doc))
  assert.equal(chosen.apply(removeReference(chosen, true)).doc.textContent, 'Fix ')
  const before = chosen.apply(chosen.tr.setSelection(TextSelection.create(chosen.doc, 4)))
  assert.equal(before.apply(removeReference(before, false)).doc.textContent, 'Fix ')
  assert.equal(removeReference(state, true), undefined)
  assert.equal(removeReference(state.apply(insertMention(state, person)), true), undefined)
})
test('filter by label, title and ID', () => {
  assert.deepEqual(matchingMentions([task, person], 'che Ma'), [person])
  assert.deepEqual(matchingMentions([task, person], 'eng-5'), [task])
  assert.deepEqual(matchingMentions([task, person], 'Csv'), [task])
})
test('multiple mentions survive draft restore and send independently of context and file', () => {
  let state = messageState({ text: 'Ask ' })
  state = state.apply(insertMention(state, person))
  state = state.apply(insertMention(state, task))
  const draft = {
    ...readMessage(state.doc),
    context: false,
    files: [{ id: 'file-1', file: new File(['brief'], 'brief.txt') }],
  }
  const restored = messageState(draft)
  assert.ok(restored.doc.eq(state.doc))
  const message = composeMessage(draft, task)
  assert.equal(message.text, 'Ask @Maya Chen @ENG-5')
  assert.equal(message.parts[1].href, person.href)
  assert.equal(messageState(message).doc.textContent, message.text)
  assert.equal(message.files[0].file.name, 'brief.txt')
  assert.equal(message.context, undefined)
})
