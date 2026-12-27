import assert from 'node:assert/strict'
import test from 'node:test'
import { followUps } from '../src/design-system/corner/agent.ts'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { answerText, requestBody } from '../src/shell/agentClient.ts'
import { evidence } from '../src/shell/agentEvidence.ts'
import { pages, readRoute } from '../src/shell/navigation.ts'
import { draftItem } from '../src/workspace.ts'

const { items } = exampleData()
const today = items.find((r) => r.id === 'stand').start
function source(path, rows = items) {
  const { page, id } = readRoute('#/' + path)
  return { page, id, items: rows, item: rows.find((r) => r.id === id), today }
}
test('page facts use domain calculations and exact links across the workspace', () => {
  for (const page of pages) assert.equal(evidence(source(page.key), 'What changed?').domain, page.group)
  const task = evidence(source('tasks/review'), 'How long?')
  assert.equal(task.currentRecord.duration, '60 minutes')
  assert.equal(task.currentRecord.project, 'Payment migration')
  assert.equal(task.records.length, 1)
  assert.equal(evidence(source('team/maya'), 'Role?').currentRecord.role, 'Senior engineer')
  assert.equal(evidence(source('projects/migrate'), 'Health?').currentRecord.health, 'Off track')
  assert.equal(evidence(source('decisions'), 'Owner?').records[0].owner, 'Aria Park')
  assert.equal(evidence(source('objectives'), 'Progress?').records[0].progressPercent, 45)
  assert.match(evidence(source('metrics'), 'Gap?').records[0].measurement, /1\.1 percentage points below/)
})

test('removing context or losing the record drops history and record data', () => {
  const query = {
    question: 'What next?',
    attached: false,
    history: [{ question: 'Private?', answer: 'Secret' }],
    mentions: ['#/team/maya'],
  }
  assert.deepEqual(requestBody(source('team'), query), { question: query.question })
  assert.deepEqual(requestBody(source('team/missing'), { ...query, attached: true }), {
    question: query.question,
  })
  const ticket = source('tasks/review')
  assert.ok(!evidence(ticket, 'Test').records.some((r) => r.title === 'Platform reliability'))
  assert.ok(
    evidence(ticket, 'Test', ['#/projects/platform']).records.some((r) => r.title === 'Platform reliability'),
  )
})

test('follow-ups use only the current uninterrupted context', () => {
  const context = { href: '#/tasks/review' }
  const previous = [
    { text: 'old', reply: 'old', context },
    { text: 'other', reply: 'secret', context: { href: '#/team' } },
    { text: 'here', reply: 'here', context },
  ]
  assert.deepEqual(followUps(previous, context), [{ question: 'here', answer: 'here' }])
  assert.deepEqual(followUps(previous), [])
})

test('private 1:1 notes stay inside the selected conversation', () => {
  const records = items.map((row) => (row.id === 'one' ? { ...row, body: 'Sensitive conversation' } : row))
  for (const path of [
    'team',
    'team/leo?tab=one-on-ones',
    'team/maya?tab=feedback',
    'calendar',
    'reports',
    'home',
  ]) {
    assert.doesNotMatch(JSON.stringify(evidence(source(path, records), 'Notes?')), /Sensitive conversation/)
  }
  assert.match(
    JSON.stringify(evidence(source('team/maya?tab=one-on-ones', records), 'Notes?')),
    /Sensitive conversation/,
  )
})

test('large collections are bounded and rank requested titles first', () => {
  const rows = Array.from({ length: 150 }, (_, i) => ({
    ...draftItem('issue'),
    title: i === 149 ? 'Unicorn' : 'Routine',
    body: 'a'.repeat(500),
  }))
  const input = evidence(source('tasks', rows), 'Where is Unicorn?')
  assert.equal(input.records[0].title, 'Unicorn')
  assert.equal(input.partial, true)
  assert.ok(JSON.stringify(input).length <= 10500)
})

test('stream decoder handles split Unicode, provider errors and early disconnects', async () => {
  function read(text) {
    const bytes = new TextEncoder().encode(text)
    const stream = new ReadableStream({
      start(controller) {
        for (const b of bytes) controller.enqueue(Uint8Array.of(b))
        controller.close()
      },
    })
    return Array.fromAsync(
      answerText(new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson' } })),
    )
  }
  assert.deepEqual(await read('{"status":"started"}\n{"text":"Hà"}\n{"text":" Nội"}\n{"done":true}\n'), [
    'Hà',
    ' Nội',
  ])
  await assert.rejects(read('{"error":"Codex offline"}\n'), /offline/)
  await assert.rejects(read('{"text":"partial"}\n'), /interrupted/)
})
test('agent selection is explicit and isolated across turns', () => {
  const query = { question: 'Plan', attached: false, history: [] }
  for (const agent of ['codex', 'claude', 'gemini', 'opencode']) {
    assert.deepEqual(requestBody(source('team'), query, agent), { question: 'Plan', agent })
    if (agent !== 'codex')
      assert.throws(() => requestBody(source('team'), { ...query, toolFiles: [] }, agent))
  }
  const context = { href: '#/team' }
  const previous = [
    { agentLabel: 'Codex', text: 'one', reply: 'private', context },
    { agentLabel: 'Claude Code', text: 'two', reply: 'new', context },
  ]
  assert.deepEqual(followUps(previous, context, 'Gemini CLI'), [])
  assert.deepEqual(followUps(previous, context, 'Codex'), [])
  assert.deepEqual(followUps(previous, context, 'Claude Code'), [{ question: 'two', answer: 'new' }])
})
