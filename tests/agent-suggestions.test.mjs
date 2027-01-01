import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { readingSource } from '../src/shell/agentContext.ts'
import { agentSuggestions } from '../src/shell/agentSuggestions.ts'
import { contributorRoute } from '../src/shell/contributorNavigation.ts'
import { readRoute } from '../src/shell/navigation.ts'

const today = '2026-12-27'
const row = (kind, id, data = {}) => ({ ...draftItem(kind), id, title: id, ...data })
const source = (path, items = [], view, preview) => {
  const { page, id } = readRoute('#/' + path)
  return readingSource({ page, id, items, item: items.find((r) => r.id === id), today }, view, preview)
}
const first = (s) => agentSuggestions(s)[0]
const labels = (s) => agentSuggestions(s).map((p) => p.label)

test('article prompts follow the active EM or IC reader and keep publisher content out of drafts', () => {
  const route = (hash) => ({ ...contributorRoute(hash), role: 'ic', items: [], today })
  const reader = readingSource(route('#/blogs?article=one'), {
    page: 'blogs',
    layout: 'Reader',
    article: { id: 'one', title: 'Publisher text', snapshot: () => assert.fail('Premature snapshot') },
  })
  const prompts = agentSuggestions(reader)
  assert.deepEqual(labels(reader), [
    'Summarize this article',
    'Explain this section',
    'Visualize architecture',
    'Explain with a diagram',
    'Compare trade-offs',
  ])
  assert.doesNotMatch(JSON.stringify(prompts), /Publisher text/)
  assert.match(prompts[2].prompt, /Mermaid architecture diagram/)
  assert.match(prompts[3].prompt, /visible excerpt/)
  assert.match(prompts[4].prompt, /only for comparable numbers/)
  assert.deepEqual(agentSuggestions({ ...reader, role: 'em' }), prompts)
  for (const other of [
    route('#/blogs'),
    route('#/blogs?article=two'),
    { role: undefined },
    { example: true },
  ])
    assert.ok(!labels({ ...reader, ...other }).includes('Visualize architecture'))
})

test('task prompts respect filters, closed work and the supplied workspace day', () => {
  const late = row('issue', 'late', { target: '2026-12-25' })
  const done = { ...late, id: 'done', status: 'Completed' }
  const due = row('issue', 'due', { target: today })
  const board = (rows) =>
    source('tasks', [late, done, due], { page: 'tasks', layout: 'Board', filters: ['Search: x'], rows })
  assert.equal(first(board([done, late, late, due])).label, 'Review 1 overdue task')
  assert.equal(first(board([done, due])).label, 'What’s due today?')
  assert.deepEqual(labels(board([{ ...late, id: 'outside' }])), ['Review these filters'])
  assert.doesNotMatch(JSON.stringify(agentSuggestions(board([done]))), /overdue|due today|work on next/)
})

test('project priorities use linked work and yield to the foreground preview', () => {
  const project = row('project', 'project')
  const late = row('issue', 'task', { projectId: 'project', target: '2026-12-20' })
  const unrelated = { ...late, id: 'other', projectId: '' }
  const items = [project, late, unrelated]
  const current = source('projects/project', items)
  assert.equal(first(current).label, 'Review 1 overdue task')
  assert.ok(labels(current).includes('Draft a project update'))
  assert.equal(agentSuggestions(current).at(-1).prompt, 'Trace links')
  const preview = source('projects/project', items, undefined, { ...late, status: 'Completed' })
  assert.ok(labels(preview).includes('Check for follow-ups'))
  assert.ok(!labels(preview).includes('Draft a project update'))
})

test('Knowledge differentiates graph, selection, evidence, trace and quality checks', () => {
  const pick = (v) => first(source('knowledge', [], { page: 'knowledge', layout: 'Graph', ...v }))
  assert.equal(pick({}).label, 'Explain this graph')
  assert.equal(pick({ selectedConceptId: 'node' }).label, 'Explain this node')
  assert.equal(pick({ selectedClaimId: 'claim' }).label, 'Explain this evidence')
  assert.match(pick({ trace: { mode: 'Path' } }).prompt, /selected path/)
  assert.match(pick({ trace: { mode: 'Impact' } }).prompt, /downstream/)
  assert.equal(pick({ layout: 'Quality' }).label, 'Prioritize quality checks')
  assert.equal(
    pick({ filters: ['Search: x'], summary: { searchResults: 0 }, rows: [] }).label,
    'Review these filters',
  )
})

test('document text stays out of drafts, hiring stays local and private records omit graph actions', () => {
  const doc = row('document', 'doc', { title: 'Private title', body: 'Private notes' })
  const prompts = agentSuggestions(source('documents/doc', [doc]))
  assert.match(prompts[0].prompt, /excerpt/)
  assert.doesNotMatch(JSON.stringify(prompts), /Private/)
  assert.deepEqual(
    agentSuggestions(source('hiring')).map((p) => p.prompt),
    ['Hiring status'],
  )
  assert.ok(!labels(source('delegation/plan', [row('delegation', 'plan')])).includes('Trace links'))
})
