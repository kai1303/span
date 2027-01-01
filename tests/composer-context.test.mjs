import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { listSources, resolveSources } from '../src/shell/agentSources.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { composeMessage, followUps } from '../src/design-system/corner/agent.ts'
import { messageState, readMessage } from '../src/design-system/corner/mentions.ts'
import { pastedCode } from '../src/design-system/corner/promptCode.ts'
import { savedTurn, restoredTurn } from '../src/shell/chatHistory.ts'

const row = (kind, id) => ({ ...draftItem(kind), id, title: id, body: 'Evidence for ' + id })
const source = {
  ...readRoute('#/home'),
  role: 'ic',
  today: '2026-12-29',
  items: [row('issue', 'one'), row('document', 'two'), row('person', 'private')],
}
const signal = new AbortController().signal
const read = async (path) => {
  assert.equal(path, '')
  return {
    posts: { archived: { title: 'Old', source: 'Hidden' } },
    sources: [{ name: 'Hidden', enabled: false }],
  }
}
test('explicit sources use workspace records, with no access from forged links or disabled blogs', async () => {
  const links = await listSources(source, read, signal)
  assert.deepEqual(
    links.map((r) => r.title),
    ['one', 'two'],
  )
  const evidence = await resolveSources(
    source,
    read,
    links.map((r) => ({ ...r, title: 'forged' })),
    'compare',
    signal,
  )
  assert.deepEqual(
    evidence.map((r) => r.title),
    ['one', 'two'],
  )
  assert.match(evidence[1].text, /Evidence for two/)
  for (const href of ['#/team/private', '#/blogs?article=archived', 'https://example.org']) {
    await assert.rejects(resolveSources(source, read, [{ href }], '', signal), /unavailable/)
  }
  const noRead = () => assert.fail('read outside IC')
  for (const other of [{ role: 'em' }, { example: true }]) {
    const view = { ...source, ...other }
    await listSources(view, noRead, signal)
    await assert.rejects(
      resolveSources(view, noRead, [{ href: '#/blogs?article=archived' }], '', signal),
      /unavailable/,
    )
  }
})
test('source links scope history and survive restoration without source content', () => {
  const page = { title: 'Current', id: 'Current', href: '#/home' }
  const link = { title: 'Doc', id: 'Doc', href: '#/documents/1' }
  const message = composeMessage({ text: 'what?', context: true, sources: [page, link] }, page, () => 'local')
  assert.equal(message.reply, undefined)
  const restored = restoredTurn(savedTurn({ ...message, reply: 'answer' }))
  assert.deepEqual(restored.sources, [link])
  assert.equal(followUps([restored], page).length, 0)
  assert.equal(followUps([restored], page, undefined, false, [link]).length, 1)
})
test('code drafts preserve literals, whitespace and language across restores', () => {
  const text = 'Compare\n```python\ndef f():\n  return "@username"\n```\nend'
  const input = messageState({ text }, true)
  const draft = readMessage(input.doc)
  assert.equal(draft.text, text)
  assert.ok(messageState(draft, true).doc.eq(input.doc))
  assert.equal(pastedCode('select a provider'), undefined)
  assert.equal(pastedCode('select * from events'), 'sql')
  assert.equal(pastedCode('const id: number = 3'), 'typescript')
})

test('an explicit skill bypasses local shortcuts and remains scoped to its agent and turn', () => {
  const skill = { agent: 'codex', id: 'f'.repeat(64), name: 'review' }
  const page = { title: 'Current', id: 'Current', href: '#/home' }
  const question = composeMessage({ text: 'Recent items', context: true, skill }, page, () => 'local')
  assert.equal(question.reply, undefined)
  const restored = restoredTurn(savedTurn({ ...question, agentLabel: 'Codex', reply: 'answer' }))
  assert.deepEqual(restored.skill, skill)
  assert.equal(followUps([restored], page, 'Codex').length, 0)
  assert.equal(followUps([restored], page, 'Codex', false, [], skill).length, 1)
})
