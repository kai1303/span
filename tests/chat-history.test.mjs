import assert from 'node:assert/strict'
import test from 'node:test'
import {
  automaticTitle,
  composeMessage,
  followUps,
  messageTitle,
  validTitle,
} from '../src/design-system/corner/agent.ts'
import { conversationTitle } from '../src/design-system/corner/chatStatus.ts'
import { chatHistory, restoredTurn, savedTurn } from '../src/shell/chatHistory.ts'
import { exampleResponse, chartExamples } from '../src/design-system/corner/resultExamples.ts'
import { parseResponse } from '../src/design-system/replies/response.ts'

const context = { id: 'Publisher', title: 'An example', href: '#/blogs?article=one' }
const base = {
  ...composeMessage({ text: 'Draw it', context: true }, context, undefined, 'workspace'),
  agentLabel: 'Codex',
}
const diagram = '\n```mermaid\nflowchart TD\n A --> B\n```'
const roundTrip = (message) => restoredTurn(JSON.parse(JSON.stringify(savedTurn(message))))

test('chat headings shorten prompts without shortening sent, stored or follow-up text', () => {
  const text = 'Review   the migration\n' + 'Further instructions. '.repeat(500).trim()
  const message = { ...base, text, reply: 'OK' }
  assert.equal(automaticTitle(messageTitle(message)), 'Review the migration')
  assert.equal(savedTurn(message).text, text)
  const restored = roundTrip(message)
  assert.equal(restored.text, text)
  assert.equal(followUps([restored], context, 'Codex', true)[0].question, text.slice(0, 500))
  assert.equal(automaticTitle('🚀'.repeat(1000)), '🚀'.repeat(71) + '…')
  assert.equal(automaticTitle('Assess '.repeat(100)), 'Assess '.repeat(10).trim() + '…')
  const files = ['plan.txt', 'notes.md'].map((name) => ({ file: new File(['private'], name) }))
  const attachment = { ...base, text: '', files }
  assert.equal(automaticTitle(messageTitle(attachment)), 'plan.txt +1')
  assert.equal(roundTrip(attachment).text, 'plan.txt +1')
  assert.equal(roundTrip(attachment).files, undefined)
})

test('automatic titles ignore trailing first-line spaces before measuring the 72-character limit', () => {
  const title = 'Review migration plan and list remaining deployment risks for production'
  const text = title + '  \nDetails'
  const message = composeMessage({ text, context: false })
  assert.equal(automaticTitle(messageTitle(message)), title)
  assert.equal(roundTrip(message).text, text)
})

test('explicit titles outrank session labels and automatic previews without truncating a rename', () => {
  const chat = { title: 'First question\nDetails', titleRevision: 0 }
  assert.equal(conversationTitle(), 'New chat')
  assert.equal(conversationTitle(chat, '  '), 'First question')
  assert.equal(conversationTitle(chat, 'Triage · Rollback'), 'Triage · Rollback')
  const title = '🌿'.repeat(160)
  assert.equal(validTitle('  ' + title + '  '), title)
  assert.equal(conversationTitle({ title, titleRevision: 1 }, 'Triage · Rollback'), title)
  for (const invalid of ['  ', 'two\nlines', 'a\rb', 'a\u2028b', title + 'x'])
    assert.equal(validTitle(invalid), undefined)
})

test('history hydrates title revisions and sends only a conditional rename, never a turn', async (t) => {
  const id = crypto.randomUUID()
  const signal = new AbortController().signal
  const writes = []
  const data = [{ ...savedTurn(base), chatTitle: 'Confirmed', titleRevision: 2 }]
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (!options.method) return Response.json(data, { headers: { ETag: '"7"' } })
    writes.push([url, options.method, options.headers['If-Match'], JSON.parse(options.body)])
    return new Response(null, { status: 204 })
  })
  const archive = chatHistory('/ic')
  const thread = await archive.read(id, signal)
  assert.equal(thread.title, 'Confirmed')
  assert.equal(thread.titleRevision, 2)
  assert.equal(thread.messages[0].text, base.text)
  await assert.rejects(archive.rename(id, '  ', 2))
  assert.deepEqual(await archive.rename(id, ' Updated ', 2), { title: 'Updated', titleRevision: 3 })
  assert.deepEqual(writes, [
    ['/ic/agent-chats/' + id + '/title', 'PUT', '"7"', { title: 'Updated', titleRevision: 2 }],
  ])
  assert.equal(thread.title, 'Confirmed')
  data[0] = savedTurn({ ...base, text: 'Old conversation\nMore' })
  const legacy = await archive.read(id, signal)
  assert.equal(legacy.title, 'Old conversation')
  assert.equal(legacy.titleRevision, 0)
})

test('a competing title refreshes the confirmed head, never blindly retrying a failed rename', async (t) => {
  const id = crypto.randomUUID()
  const statuses = [409, 412, 503]
  const latest = { title: 'Other tab', titleRevision: 3 }
  const attempts = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    if (!options.method) return Response.json([{ id, ...latest }], { headers: { ETag: '"0"' } })
    attempts.push(JSON.parse(options.body).titleRevision)
    return new Response(null, { status: statuses.shift() })
  })
  const archive = chatHistory('/ic')
  assert.deepEqual(await archive.rename(id, 'Old edit', 2), { ...latest, stale: true })
  await assert.rejects(archive.rename(id, 'New edit', 3))
  await assert.rejects(archive.rename(id, 'New edit', 3))
  assert.deepEqual(attempts, [2, 3, 3])
})

test('saved chats retain Markdown and only continue matching questions', () => {
  const restored = roundTrip({ ...base, reply: diagram, elapsedMs: 122 })
  assert.equal(restored.reply, diagram)
  assert.equal(restored.elapsedMs, 122)
  assert.deepEqual(followUps([restored], context, 'Codex', true), [{ question: base.text, answer: diagram }])
  for (const [view, agent, access] of [
    [undefined, 'Codex', true],
    [{ ...context, href: '#/blogs?article=two' }, 'Codex', true],
    [context, 'Claude', true],
    [context, 'Codex', false],
  ])
    assert.deepEqual(followUps([restored], view, agent, access), [])
})

test('structured answers and charts survive without hidden inputs, tool payloads or action grants', () => {
  const response = parseResponse(exampleResponse())
  const saved = savedTurn({
    ...base,
    files: [{ file: new File(['secret'], 'secret.txt') }],
    entities: new Map(),
    localContent: 'secret',
    response: {
      ...response,
      proposal: 'secret',
      outputs: { files: [{ path: 'secret' }] },
      tools: [{ result: 'secret' }],
    },
  })
  assert.doesNotMatch(JSON.stringify(saved), /secret|proposal|localContent|entities":\{|commentary/)
  const message = restoredTurn(JSON.parse(JSON.stringify(saved)))
  assert.deepEqual(message.response.components, response.components)
  assert.deepEqual(message.response.tools, [])
  const charts = parseResponse(chartExamples())
  assert.deepEqual(roundTrip({ ...base, response: charts }).response.components, charts.components)
})
test('unfinished turns restore as interrupted without a live request or follow-up', () => {
  const restored = roundTrip({ ...base, pending: true })
  assert.equal(restored.error, 'Reply interrupted. Send a new message to try again.')
  assert.ok(!restored.pending)
  assert.deepEqual(followUps([restored], context, 'Codex', true), [])
  assert.throws(() =>
    restoredTurn({ ...savedTurn(base), context: { ...context, href: 'javascript:alert(1)' } }),
  )
})
test('the tab scopes selection and draft text by workspace and conversation, excluding file bytes', (t) => {
  const values = new Map()
  const sessionStorage = {
    getItem: (key) => values.get(key),
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { value: sessionStorage, configurable: true })
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'sessionStorage', prior)
    else delete globalThis.sessionStorage
  })
  const id = crypto.randomUUID()
  chatHistory('/ic').remember(id, false, 'full')
  assert.deepEqual(chatHistory('/ic').initial, { id, context: false, mode: 'full' })
  assert.equal(chatHistory('/ic-example').initial.id, '')
  assert.equal(chatHistory('/personal').initial.id, '')
  chatHistory('/ic').remember('', true, 'closed')
  assert.equal(values.size, 0)
  const input = {
    text: 'Ask @Team',
    parts: ['Ask ', { id: 'Team', title: 'Team', href: '#/team' }],
    quote: 'Sample',
    context: false,
  }
  chatHistory('/ic').saveDraft(id, { ...input, files: [{ file: new File(['private'], 'secret.txt') }] })
  assert.deepEqual(chatHistory('/ic').draft(id), input)
  // A tab from an older build can contain a partially edited question. Restore only its unsent text.
  const [key] = values.keys()
  values.set(key, JSON.stringify({ ...input, revision: { index: 0, original: { text: '', context: true } } }))
  assert.deepEqual(chatHistory('/ic').draft(id), input)
  assert.equal(chatHistory('/ic-example').draft(id), undefined)
  assert.equal(chatHistory('/ic').draft(''), undefined)
  assert.equal(roundTrip({ ...base, quote: 'Sample' }).quote, 'Sample')
  chatHistory('/ic').saveDraft(id)
  assert.equal(values.size, 0)
})

test('opening a background reply waits for its save before acknowledging the exact turn', async (t) => {
  const id = crypto.randomUUID()
  const key = crypto.randomUUID()
  const commit = Promise.withResolvers()
  const writes = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (!options.method) return Response.json([], { headers: { ETag: '"0"' } })
    writes.push([url, JSON.parse(options.body)])
    if (url.includes('/turns/')) await commit.promise
    return new Response(null, { status: 204 })
  })
  const archive = chatHistory('/ic')
  await archive.list(new AbortController().signal)
  const pending = archive.save(id, key, { ...base, reply: 'Ready' }, true)
  const receipt = archive.markRead(id, key)
  await Promise.resolve()
  assert.equal(writes.length, 1)
  assert.equal(writes[0][1].unread, true)
  commit.resolve()
  await Promise.all([pending, receipt])
  assert.deepEqual(writes[1], ['/ic/agent-chats/' + id + '/read', { turn: key }])
})

test('Factory history retains public commentary and tool status without payloads or actions', () => {
  const turn = {
    ...base,
    context: { ...context, href: '#/factory?run=one' },
    reply: 'Done',
    response: {
      messages: [{ id: 'm', text: 'Checked\ntoken=private', phase: 'commentary', status: 'complete' }],
      tools: [{ id: 't', name: 'shell', status: 'running', arguments: 'private', result: 'private' }],
      factoryReview: { token: 'private' },
      items: [
        { type: 'message', id: 'm' },
        { type: 'tool', id: 't' },
      ],
      components: [],
    },
  }
  assert.doesNotMatch(JSON.stringify(savedTurn(turn)), /private|factoryReview/)
  const restored = roundTrip(turn).response
  assert.equal(restored.messages[0].text, 'Checked\n[sensitive line omitted]')
  assert.deepEqual(restored.tools, [{ id: 't', name: 'shell', status: 'interrupted', arguments: '' }])
  assert.deepEqual(restored.items, turn.response.items)
})
