import test from 'node:test'
import assert from 'node:assert/strict'
import { chatFiles, latestFiles } from '../src/design-system/corner/chatFiles.ts'
import { composeMessage } from '../src/design-system/corner/agent.ts'
import { answerText, chatAccess, requestBody } from '../src/shell/agentClient.ts'
import { applyEvent } from '../src/shell/agentEvents.ts'

const path = 'plan.md'
const original = { path, content: 'hello' }
const outputs = { files: [original], changes: [] }
const previous = [{ tools: true, response: { outputs } }]
const file = (name, data) => ({ file: new File([data], name) })

test('Codex uses isolated file sessions for attachments, saved copies and explicit file requests', async () => {
  const query = { attached: false, question: 'Revise' }
  assert.deepEqual(requestBody({}, query), { question: 'Revise' })
  assert.deepEqual(requestBody({}, { ...query, toolFiles: [] }), { question: 'Revise', toolFiles: [] })
  assert.deepEqual(latestFiles([]), [])
  assert.deepEqual(
    latestFiles([...previous, { tools: true, error: 'Stopped', response: { outputs: { files: [] } } }]),
    [original],
  )
  assert.deepEqual(latestFiles([...previous, { tools: true, response: { outputs: { files: [] } } }]), [])
  assert.deepEqual(await chatFiles(previous, [file('notes.txt', 'Hi')]), [
    original,
    { path: 'notes.txt', content: 'Hi' },
  ])
  const draft = { context: true, text: 'Summary', files: [file('notes.txt', 'Hi')] }
  const sent = composeMessage(draft, { id: 'x' }, () => 'local', chatAccess(draft.text, true))
  assert.equal(sent.reply, undefined)
  assert.equal(sent.tools, true)
  assert.equal(sent.spanMcp, false)
  assert.equal(chatAccess('Revise it', true), 'files')
  assert.equal(chatAccess('Write a release brief for this ticket in brief.md', false), 'files')
  assert.equal(chatAccess('What does brief.md contain?', false), 'workspace')
  assert.equal(chatAccess('Create a task to review notes.txt', false), 'workspace')
})

test('reject duplicates, binary files and oversized attachments before sending', async () => {
  await assert.rejects(chatFiles(previous, [file('PLAN.md', 'a')]), /already/)
  await assert.rejects(chatFiles([], [file('new.bin', new Uint8Array([255]))]), /UTF-8/)
  await assert.rejects(chatFiles([], [file('new.bin', 'x'.repeat(32001))]), /32 KB/)
})

test('stream upserts tools, preserves order and output, and returns final prose once', async () => {
  const tool = { id: 'a', name: 'shell', status: 'running', arguments: '{}' }
  const events = [
    { commentary: { id: 'msg', status: 'complete', phase: 'commentary', text: 'Checking' } },
    { tool },
    { toolDelta: { id: 'a', text: 'ok' } },
    { tool: { ...tool, status: 'completed', result: 'Exit 0\nok' } },
    { text: 'Done' },
    { outputs },
    { done: true },
  ]
  const stream = new Response(events.map((e) => JSON.stringify(e) + '\n').join(''), {
    headers: { 'content-type': 'application/x-ndjson' },
  })
  const states = []
  let reply = ''
  for await (const part of answerText(stream, { onResponse: (r) => states.push(r) })) reply += part
  assert.equal(reply, 'Done')
  assert.equal(states[1].tools[0].status, 'running')
  assert.equal(states[2].tools[0].result, 'ok')
  const last = states.at(-1)
  assert.deepEqual(
    last.items.map((i) => i.id),
    ['msg', 'a'],
  )
  assert.equal(last.tools[0].result, 'Exit 0\nok')
  assert.deepEqual(last.outputs, outputs)
  assert.equal(applyEvent(last, { toolDelta: { id: 'a', text: 'late' } }), last)
  assert.throws(() => applyEvent(last, { tool: { ...tool, status: 'approved' } }))
})

test('interleaved message snapshots, progress, corrections and tool output keep one ordered transcript', async () => {
  const note = { id: 'm', text: 'Look', status: 'streaming', phase: 'commentary' }
  const tool = { id: 't', name: 'shell', arguments: '', status: 'running' }
  const events = [
    { commentary: note },
    { commentary: { ...note, text: 'Looking' } },
    { response: { messages: [], tools: [tool], components: [] } },
    { toolDelta: { id: 't', text: 'output' } },
    { commentary: { ...note, text: 'Looked', status: 'complete' } },
    { commentary: note },
    { text: 'Dra' },
    { replace: true, text: 'Final' },
    { text: ' answer' },
    { done: true },
  ]
  const stream = new Response(events.map((e) => JSON.stringify(e) + '\n').join(''), {
    headers: { 'content-type': 'application/x-ndjson' },
  })
  let reply = ''
  const states = []
  for await (const part of answerText(stream, {
    onResponse: (r) => states.push(r),
    onReplace: (text) => (reply = text),
  }))
    reply += part
  assert.equal(reply, 'Final answer')
  assert.equal(states[1].messages[0].text, 'Looking')
  const last = states.at(-1)
  assert.equal(last.messages[0].text, 'Looked')
  assert.equal(last.tools[0].result, 'output')
  assert.deepEqual(
    last.items.map((i) => i.id),
    ['m', 't'],
  )
})
