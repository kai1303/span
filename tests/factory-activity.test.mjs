import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { applyEvent } from '../src/shell/agentEvents.ts'
import { restoredTurn, savedTurn } from '../src/shell/chatHistory.ts'
import { designVersion } from '../src/domains/factory/model.ts'
import { draftLink, linkDraft } from '../src/domains/factory/intakeActivity.ts'

const ticket = { id: 'ST-42', title: 'Trace searches' }
const repository = 'studio/search'
const target = { ticket, repository, revision: 3 }
const session = { target, stage: 'specReview', openQuestions: false, tasksReady: true }
const inspection = {
  kind: 'inspection',
  repository,
  entry: 'search.ts',
  commit: 'ab34cd56',
  directory: false,
  count: 16,
  shortened: true,
}
const examples = [
  [
    'factory_discover_context',
    { kind: 'discovery', total: 0, tickets: [], repositories: [], repositoryCount: 0 },
    '0 matching tickets',
  ],
  ['factory_inspect_repository', inspection, '16 lines read'],
  ['factory_inspect_repository', { ...inspection, directory: true, entry: '.' }, 'Repository root'],
  ['factory_get_session', { kind: 'session', session }, 'Draft v3 · Tasks ready for review'],
  ['factory_get_session', { kind: 'sessions', sessions: [session], total: 1 }, '1 recent session'],
  ['factory_get_session', { kind: 'sessions', sessions: [], total: 0 }, '0 recent sessions'],
  [
    'factory_generate_spec',
    { kind: 'specification', ticket, repository, position: 3 },
    'Queue position when requested · 3',
  ],
  ['factory_revise_spec', { kind: 'revision', target }, 'Revision requested for draft v3'],
  ['factory_generate_tasks', { kind: 'tasks', target }, 'Task breakdown requested for draft v3'],
  ['factory_start_coding', { kind: 'coding', target, check: 'node' }, 'Approved draft v3'],
]
function restore(name, details, outcome = 'success') {
  const tool = {
    name,
    id: 'tool',
    status: 'completed',
    outcome,
    arguments: 'private input',
    result: 'private result',
    details,
  }
  const turn = {
    text: 'Question',
    tools: false,
    spanMcp: true,
    context: { id: 'Extensions', title: 'Factory', href: '#/factory' },
    response: { ...applyEvent(undefined, { tool }), factoryReview: { token: 'private approval' } },
  }
  const serialized = JSON.stringify(savedTurn(turn))
  assert.doesNotMatch(serialized, /private|factoryReview/)
  return restoredTurn(JSON.parse(serialized)).response.tools[0]
}

test('All Factory tools restore readable activity without replaying a review or rendering payloads', async (t) => {
  const server = await createServer({
    configFile: false,
    logLevel: 'silent',
    server: { middlewareMode: true, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => server.close())
  const { intakePresentation } = await server.ssrLoadModule('/src/domains/factory/IntakeToolDetails.tsx')
  const render = (tool) => renderToStaticMarkup(intakePresentation(tool).content)
  for (const [name, details, text] of examples) {
    const restored = restore(name, details)
    assert.deepEqual(restored.details, details)
    const html = render(restored)
    assert.ok(html.includes(text), html)
    assert.doesNotMatch(html, /factory_|<button|private/)
    assert.match(render(restore(name, undefined)), /weren’t saved|were saved/)
    assert.match(render(restore(name, { kind: 'issue', reason: 'changed' }, 'failed')), /latest version/)
    assert.match(render({ ...restored, status: 'interrupted', outcome: undefined }), /Interrupted/)
    assert.equal(restore(name, { ...details, token: 'private' }).details, undefined)
  }
  assert.equal(intakePresentation({ name: 'span_search' }), undefined)
  assert.equal(restore('factory_generate_tasks', { kind: 'coding', target, check: 'npm' }).details, undefined)
  assert.equal(
    restore('factory_inspect_repository', { ...inspection, entry: '/private/readme' }).details,
    undefined,
  )
  assert.equal(
    restore('factory_get_session', { kind: 'session', session: { ...session, stage: 'private' } }).details,
    undefined,
  )
  const declined = restore('factory_start_coding', { kind: 'issue', reason: 'declined' }, 'failed')
  assert.match(render(declined), /declined/)
  assert.doesNotMatch(render(declined), /Approved/)
})

test('Revision and task results stay bound to the requested version across later edits', () => {
  const spec = { spec: 'FR-001 Search', research: 'First pass', plan: 'Keep search local' }
  const docs = { ...spec, tasks: '- [ ] T001 Trace FR-001', analysis: '1 linked' }
  const run = {
    task: ticket.id,
    title: ticket.title,
    path: '/private/search',
    specKit: {
      revisions: [spec, spec, spec, docs, { ...docs, tasks: 'Changed' }].map((documents) => ({ documents })),
    },
  }
  const tool = restore('factory_generate_tasks', { kind: 'tasks', target })
  const ready = linkDraft(tool, run, 4, true)
  assert.equal(ready[draftLink].taskCount, 1)
  assert.deepEqual(ready[draftLink].files, ['tasks', 'analysis'])
  assert.equal(ready[draftLink].repository, repository)
  assert.equal(linkDraft(tool, run, 5, true)[draftLink], undefined)
  assert.equal(linkDraft(tool, run, 4, false)[draftLink].taskCount, undefined)
  assert.equal(linkDraft(tool, { ...run, task: 'other' }, 4, true)[draftLink], undefined)
  assert.deepEqual(linkDraft(restore('factory_revise_spec'), run, 2, true)[draftLink].files, [])
  assert.equal(linkDraft(restore('factory_generate_tasks'), run, 4, true)[draftLink].taskCount, 1)
})

test('Agreement keeps a stable design number and the task review on its own snapshot', () => {
  const draft = {
    spec: 'FR-001 No query text',
    plan: 'Measure duration',
    research: 'Read the search handler',
    questions: '',
    tasks: '',
    analysis: '',
  }
  const prepared = { ...draft, tasks: '- [ ] T001 Check FR-001', analysis: 'Covered' }
  const rows = [
    { feedback: '', documents: draft },
    { feedback: '', documents: prepared },
    { feedback: 'Change the threshold', documents: draft },
    { feedback: '', documents: prepared },
  ]
  const kit = { revisions: rows }
  assert.deepEqual(
    rows.map((_, i) => designVersion(kit, i + 1)),
    [1, 1, 2, 2],
  )
  const run = { task: ticket.id, title: ticket.title, path: '/private/search', specKit: kit }
  const tasks = restore('factory_generate_tasks', { kind: 'tasks', target: { ...target, designVersion: 2 } })
  const activity = linkDraft(tasks, run, 4, true)[draftLink]
  assert.equal(activity.revision, 2)
  assert.equal(activity.taskCount, 1)
  assert.deepEqual(activity.files, ['tasks', 'analysis'])
  assert.equal(linkDraft(tasks, run, 2, true)[draftLink], undefined)
  const agreed = {
    ...run,
    specKit: { revisions: [rows[1], { feedback: 'Agreed on threshold', documents: prepared }] },
  }
  const first = linkDraft(restore('factory_generate_spec'), agreed, 1, true)[draftLink]
  assert.equal(first.revision, 1)
  assert.equal(first.taskCount, 1)
  assert.deepEqual(first.files, ['research', 'spec', 'plan', 'tasks', 'analysis'])
  assert.equal(linkDraft(restore('factory_revise_spec'), agreed, 2, true)[draftLink].revision, 2)
})
