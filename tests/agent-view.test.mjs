import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { readRoute } from '../src/shell/navigation.ts'
import { agentContext, localReply, readingSource } from '../src/shell/agentContext.ts'
import { requestBody } from '../src/shell/agentClient.ts'
import { followUps } from '../src/design-system/corner/agent.ts'

const task = (id) => ({ ...draftItem('issue'), id, title: 'Task ' + id })
const items = [task('first'), task('second')]
const route = (path) => {
  const { page, id } = readRoute('#/' + path)
  return { page, id, items, item: items.find((r) => r.id === id), today: '2026-12-27' }
}
const ask = (source) =>
  requestBody(source, { question: 'Summarize this', attached: true, history: [] }).context
const board = { page: 'tasks', layout: 'Board', filters: ['Status: Planned'], rows: [items[1]] }

test('Knowledge follows the selected evidence only while it is still approved', () => {
  const claim = {
    id: 'link1',
    app: 'slack',
    title: 'Planning',
    url: '',
    subject: 'Rollout',
    relation: 'dependsOn',
    object: 'Review',
    quote: 'Rollout needs a review.',
    approved: true,
    observedAt: 1,
  }
  const view = { page: 'knowledge', layout: 'Explorer', rows: [], selectedClaimId: claim.id }
  const source = readingSource(route('knowledge'), view)
  const selected = ask({ ...source, claims: [claim] })
  assert.equal(selected.page, 'Knowledge')
  assert.equal(selected.knowledge[0].quote, claim.quote)
  assert.deepEqual(ask({ ...source, claims: [{ ...claim, approved: false }] }).knowledge, [])
  assert.deepEqual(ask({ ...source, claims: [] }).knowledge, [])
  const other = readingSource(route('knowledge'), { ...view, selectedClaimId: 'link2' })
  assert.deepEqual(
    followUps([{ text: 'This?', reply: 'Planning', context: agentContext(source) }], agentContext(other)),
    [],
  )
})

test('a preview supersedes the open record and closing it restores the correct draft and scope', () => {
  const detail = route('tasks/first')
  const preview = readingSource(detail, board, { ...items[1], title: 'Draft title' })
  const current = ask(preview)
  assert.equal(current.currentRecord.title, 'Draft title')
  assert.equal(current.currentView.surface, 'preview')
  assert.equal(current.currentView.layout, undefined)
  assert.equal(agentContext(preview).href, '#/tasks/second')
  assert.equal(ask(readingSource(detail, board)).currentRecord.title, 'Task first')
  assert.equal(ask(readingSource(route('tasks/missing'), board)), undefined)
  assert.equal(ask(readingSource(route('projects'), board)).currentView.layout, undefined)
})

test('filtered and empty lists constrain local answers and agent evidence without reusing prior filters', () => {
  const visible = readingSource(route('tasks'), board)
  const empty = readingSource(route('tasks'), { ...board, filters: ['Status: Completed'], rows: [] })
  assert.equal(localReply(visible, 'Recent items'), 'TASK-SECOND · Task second')
  assert.equal(localReply(empty, 'Recent items'), 'No items found.')
  assert.equal(ask(visible).currentView.matchingRecords, 1)
  assert.deepEqual(
    ask(visible).records.map((row) => row.title),
    ['Task second'],
  )
  assert.deepEqual(ask(empty).records, [])
  const previous = [{ text: 'Who?', reply: 'Person', context: agentContext(visible) }]
  assert.equal(followUps(previous, agentContext(visible)).length, 1)
  assert.deepEqual(followUps(previous, agentContext(empty)), [])
  assert.deepEqual(requestBody(visible, { attached: false, question: 'Alone', history: previous }), {
    question: 'Alone',
  })
})

test('only workspace rows become evidence and selections keep their positions within the budget', () => {
  const rows = Array.from({ length: 40 }, (_, i) => task(String(i)))
  const source = readingSource(
    { ...route('tasks'), items: rows },
    { ...board, rows: [...rows, task('outside')] },
  )
  const result = ask({ ...source, visible: new Set(['37']), picked: new Set(['38', 'outside']) })
  assert.equal(result.currentView.matchingRecords, 40)
  assert.equal(result.records[0].viewPosition, 39)
  assert.equal(result.records[0].selected, true)
  assert.equal(result.records[1].onScreen, true)
  assert.ok(result.partial && result.records.length <= 24 && JSON.stringify(result).length <= 10500)
  assert.doesNotMatch(JSON.stringify(result), /outside/)
})

test('a limited Inbox selection follows the real visible draft and never trusts a route ID alone', () => {
  const inbox = route('inbox/second')
  const view = { page: 'inbox', layout: 'Priority', rows: [items[1]] }
  assert.equal(
    ask(readingSource(inbox, { ...view, focus: { ...items[1], title: 'Edited' } })).currentRecord.title,
    'Edited',
  )
  assert.equal(ask(readingSource(inbox, { ...view, rows: [] })).currentRecord, undefined)
  assert.equal(ask(readingSource(inbox, { ...view, focus: task('outside') })).currentRecord, undefined)
})
