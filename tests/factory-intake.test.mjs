import test from 'node:test'
import { applyEvent } from '../src/shell/agentEvents.ts'
import { draftLink } from '../src/domains/factory/intakeActivity.ts'
import { groupSummary, toolSummary } from '../src/design-system/replies/toolSummary.ts'
import { triageActivity, triageTranscript, triageRevisions } from '../src/domains/factory/triageTranscript.ts'
import { restoredTurn, savedTurn } from '../src/shell/chatHistory.ts'
import { followUps } from '../src/design-system/corner/agent.ts'
import assert from 'node:assert/strict'
import { draftChanges } from '../src/domains/factory/draftChanges.ts'
import { revisionFeedback } from '../src/domains/factory/clarifications.ts'
import {
  capacity,
  nextAction,
  runStatus,
  sessionAge,
  specPreview,
  taskReviewAction,
  visitChatId,
} from '../src/domains/factory/model.ts'
import { intakeOptions, projectDocuments, taskFiles } from '../src/domains/factory/intake.ts'
import { planOverview, reviewSummary, taskOverview, taskReview } from '../src/domains/factory/taskReview.ts'
import { agentSuggestions } from '../src/shell/agentSuggestions.ts'
import { factoryMentions } from '../src/shell/factoryMentions.ts'
import { matchingMentions, mentionText, referenceName } from '../src/design-system/corner/mentions.ts'

const tickets = [
  { id: 'search', title: 'Search', kind: 'project' },
  { id: 'a', title: 'CSV export', kind: 'issue', status: 'Open', projectId: 'search' },
  { id: 'b', title: 'CSV import', kind: 'issue', status: 'Open' },
  { id: 'c', title: 'CSV export search', kind: 'issue', status: 'Completed' },
  { id: 'd', title: 'CSV export search', kind: 'issue', status: 'Canceled' },
]

test('Intake always uses the original conversation and older visits retain their saved IDs', () => {
  const run = { id: 'aaaa0000-1111-4222-8333-444444444455' }
  const visit = { run, order: 0 }
  assert.equal(visitChatId(visit), 'aaaa0000-1111-8222-8333-444444444400')
  run.triageChat = 'cccc0000-1111-4222-8333-444444444455'
  assert.equal(visitChatId(visit), run.triageChat)
  assert.equal(visitChatId({ run, order: 1 }), 'aaaa0000-1111-8222-8333-444444444401')
})

test('Factory chat searches open tickets and checkout names without exposing paths', () => {
  const source = { page: { key: 'factory' }, items: tickets, role: 'ic' }
  assert.deepEqual(agentSuggestions(source), [])
  const options = factoryMentions(source, {
    repositories: ['/private/work/service', '/private/work/export'],
    origins: { '/private/work/export': 'demo/export' },
    available: ['demo/export', 'demo/website'],
  })
  assert.deepEqual(
    options.map((item) => item.id),
    ['a', 'b', 'service', 'demo/export', 'demo/website'],
  )
  assert.deepEqual(
    options.map((item) => item.reference),
    ['ticket', 'ticket', 'repository', 'github', 'github'],
  )
  assert.equal(options[0].summary, 'Open')
  assert.equal(options[2].previewHref, '#/integrations?view=repositories')
  assert.equal(options[4].previewHref, 'https://github.com/demo/website')
  assert.deepEqual(
    matchingMentions(options, 'ticket csv export').map((item) => item.id),
    ['a'],
  )
  assert.deepEqual(
    matchingMentions(options, 'demo/web').map((item) => item.id),
    ['demo/website'],
  )
  assert.doesNotMatch(JSON.stringify(options), /private\/work/)
  const many = Array.from({ length: 20 }, (_, i) => ({ ...options[0], id: String(i) }))
  assert.ok(matchingMentions([...many, ...options], '').some((item) => item.id === 'demo/export'))
})
test('Factory uses the short Span ticket label without changing the reference sent to the agent', () => {
  const id = '39fbee32-d764-4981-9980-a2bc57dac0ba'
  const items = [{ ...tickets[1], id }]
  const [ticket] = factoryMentions({ page: { key: 'factory' }, items, role: 'ic' })
  assert.equal(referenceName(ticket), 'TASK-39FBEE32')
  assert.equal(mentionText(ticket), '@' + id)
})
test('Factory review stays on the active tool and only the session ID follows the chat', () => {
  const tool = { id: 'span-1', name: 'factory_generate_spec', arguments: '', status: 'running' }
  const factoryReview = { token: 'private-decision', details: { path: '/private/checkout' } }
  assert.equal(applyEvent(undefined, { factoryReview }).factoryReview, undefined)
  const active = applyEvent(applyEvent(undefined, { tool }), { factoryReview })
  assert.equal(active.factoryReview, factoryReview)
  const context = { id: 'Extensions', title: 'Software factory', href: '#/factory' }
  const turn = { text: 'Draft a spec', context, agentLabel: 'Codex', spanMcp: true }
  assert.doesNotMatch(
    JSON.stringify(savedTurn({ ...turn, pending: true, response: active })),
    /private-decision|private\/checkout/,
  )
  const factorySession = '39fbee32-d764-4981-9980-a2bc57dac0ba'
  const response = applyEvent(active, {
    tool: { ...tool, status: 'completed', outcome: 'success' },
    factorySession,
  })
  assert.equal(response.factoryReview, undefined)
  const history = followUps([{ ...turn, response, reply: 'Draft started.' }], context, 'Codex', true)
  assert.equal(history[0].answer, '[Factory session ' + factorySession + '] Draft started.')
  assert.equal(
    applyEvent(active, { tool: { ...tool, status: 'completed', outcome: 'failed' }, factorySession })
      .factorySession,
    undefined,
  )
})
test('Intake shows one validated answer with both tool histories, including after reload', () => {
  const tool = { id: 'one', arguments: '', status: 'completed', outcome: 'success' }
  const text = { id: 'text', phase: 'final_answer', status: 'complete' }
  const result = {
    id: 'worker',
    footer: 'revision 1',
    at: 300,
    elapsedMs: 170,
    reply: 'Validated result',
    response: {
      messages: [{ ...text, text: 'Validated result' }],
      tools: [{ ...tool, name: 'shell' }],
      components: [],
    },
  }
  for (const name of ['factory_generate_spec', 'factory_revise_spec', 'factory_generate_tasks']) {
    const request = {
      sentAt: 100,
      text: 'Please do that',
      context: { id: 'Extensions', title: 'Factory', href: '#/factory' },
      tools: false,
      spanMcp: true,
      reply: 'Premature answer',
      response: {
        messages: [
          { ...text, id: 'progress', phase: 'commentary', text: 'Checking' },
          { ...text, text: 'Premature answer' },
        ],
        tools: [{ ...tool, name }],
        components: [],
      },
    }
    const saved = JSON.stringify(savedTurn(request))
    assert.doesNotMatch(saved, /Premature answer/)
    for (const turn of [{ ...request, pending: true }, request, restoredTurn(JSON.parse(saved))]) {
      const waiting = triageTranscript([turn], []).messages[0]
      assert.equal(waiting.reply, undefined)
      assert.equal(waiting.response.deferred, true)
      assert.deepEqual(
        waiting.response.messages.map((m) => m.text),
        ['Checking'],
      )
      const { messages, followUps } = triageTranscript([turn], [result])
      assert.deepEqual(followUps, [])
      assert.equal(messages.length, 1)
      assert.equal(messages[0].reply, result.reply)
      assert.equal(messages[0].footer, result.footer)
      assert.equal(waiting.footer, undefined)
      assert.equal(messages[0].elapsedMs, 200)
      assert.equal(messages[0].response.deferred, false)
      assert.deepEqual(
        messages[0].response.messages.map((m) => m.text),
        ['Checking', result.reply],
      )
      assert.deepEqual(
        messages[0].response.tools.map((t) => t.name),
        [name, 'shell'],
      )
      assert.equal(new Set(messages[0].response.tools.map((t) => t.id)).size, 2)
    }
    const later = { sentAt: 220, text: 'Any news?', reply: 'Still preparing.' }
    const live = {
      ...result,
      at: 130,
      elapsedMs: 0,
      pending: true,
      reply: '',
      footer: undefined,
      response: { ...result.response, messages: [] },
    }
    const inProgress = triageTranscript([request, later], [live])
    assert.deepEqual(inProgress.followUps, [])
    assert.equal(inProgress.messages[0].pending, true)
    assert.equal(inProgress.messages[0].reply, undefined)
    assert.equal(inProgress.messages[0].elapsedMs, undefined)
    assert.deepEqual(
      inProgress.messages[0].response.tools.map((t) => t.name),
      [name, 'shell'],
    )
    assert.equal(inProgress.messages[1], later)
    const interrupted = triageTranscript([request, later], [result])
    assert.deepEqual(interrupted.followUps, [])
    assert.equal(interrupted.messages[0].reply, result.reply)
    assert.equal(interrupted.messages[0].footer, result.footer)
    assert.equal(interrupted.messages[1], later)
    const manual = { ...result, id: 'manual', elapsedMs: 10, footer: 'revision 2' }
    assert.deepEqual(triageTranscript([request, later], [manual]).followUps, [manual])
    assert.equal(interrupted.messages[1].footer, undefined)
    const followOn = triageTranscript([request, { ...later, sentAt: 400 }], [result])
    assert.deepEqual(
      followOn.messages.map((m) => m.footer),
      [result.footer, undefined],
    )
  }
})

test('Intake keeps normal questions, unsuccessful generation and execution approvals visible', () => {
  for (const [name, outcome] of [
    ['factory_get_session', 'success'],
    ['factory_start_coding', 'success'],
    ['factory_generate_spec', 'failed'],
    ['factory_generate_spec', 'declined'],
  ]) {
    const response = { tools: [{ name, status: 'completed', outcome }] }
    const turn = { sentAt: 1, reply: 'Chat answer', response }
    assert.equal(triageTranscript([turn], []).messages[0], turn)
  }
})

test('intake matches only open issues and registered repositories, leaving ties undecided', () => {
  const repos = ['/project/inbox', '/project/search']
  const best = intakeOptions(tickets, repos, 'Build CSV export')
  assert.equal(best.task.id, 'a')
  assert.equal(best.path, repos[1])
  assert.deepEqual(
    best.tasks.map((row) => row.id),
    ['a', 'b'],
  )
  const ambiguous = intakeOptions(tickets, repos, 'Build CSV')
  assert.equal(ambiguous.task, undefined)
  assert.equal(ambiguous.path, undefined)
  assert.equal(intakeOptions(tickets, [], 'Search').path, undefined)
  assert.equal(intakeOptions(tickets, repos, '').task, undefined)
})

test('discovery separates same-project references and paths explicitly named in tasks', () => {
  const doc = { kind: 'document', projectId: 'search', title: 'Export policy' }
  const items = [...tickets, doc, { ...doc, projectId: '' }, { ...doc, projectId: 'private' }]
  assert.deepEqual(projectDocuments(items, 'a'), [doc])
  assert.deepEqual(projectDocuments(items, 'b'), [])
  assert.deepEqual(projectDocuments(items, 'unavailable'), [])
  assert.deepEqual(
    taskFiles(
      '- [ ] T001 Edit `src/export.ts` and tests/export.test.ts (FR-001).\n- [ ] T002 Check src/export.ts.',
    ),
    ['src/export.ts', 'tests/export.test.ts'],
  )
  assert.deepEqual(taskFiles('No paths are known yet'), [])
})

test('review highlights outstanding decisions only and previews requirements and assumptions', () => {
  const run = { stage: 'specReview', specKit: { revisions: [{ documents: { questions: 'Which fields?' } }] } }
  assert.equal(nextAction(run), undefined)
  assert.equal(runStatus(run), 'Open questions')
  run.specKit.revisions.push({ documents: { questions: ' ' } })
  assert.equal(nextAction(run), undefined)
  assert.equal(taskReviewAction(run), undefined)
  assert.equal(nextAction({ stage: 'review' }), 'Check verification')
  const checked = {
    stage: 'review',
    base: 'base',
    tree: 'tree',
    patch: 'diff',
    checks: 'passed',
    check: 'patch',
  }
  assert.equal(nextAction(checked), 'Review patch')
  assert.equal(nextAction({ stage: 'failed' }), 'Inspect failure')
  for (const stage of ['planning', 'approved', 'coding', 'discarded', 'cancelled'])
    assert.equal(nextAction({ stage }), undefined)
  assert.equal(sessionAge(1000, 121000), 'Started 2m ago')
  assert.equal(sessionAge(60000, 0), 'Started just now')
  assert.deepEqual(
    specPreview(
      '## Export\n- **FR-001** Use CSV\n- FR-002 Preserve filters\n## Assumptions\n- UTF-8\n## Tests\nCover FR-001',
    ),
    {
      summary: '- FR-001 Use CSV',
      requirements: 2,
      assumptions: '- UTF-8',
    },
  )
})

test('Intake links only explicit references on task lines in the selected revision', () => {
  const spec = 'FR-002 Preserve filters\n- **FR-001:** Export CSV\nFR-003 Redact names\nVerify FR-001'
  const tasks = [
    '## Export for FR-003',
    '- [ ] T002 Export FR-001 and FR-002, including FR-001.',
    '- [ ] T003 Check FR-002.',
    '- [ ] T004 Set up tests.',
    'Notes about FR-003',
    '- [ ] T005 Check FR-0030.',
  ].join('\r\n')
  assert.deepEqual(taskReview({ spec, tasks }), {
    count: 4,
    links: [
      { id: 'FR-002', text: 'Preserve filters', tasks: ['T002', 'T003'] },
      { id: 'FR-001', text: 'Export CSV', tasks: ['T002'] },
      { id: 'FR-003', text: 'Redact names', tasks: [] },
    ],
  })
  assert.deepEqual(taskReview({ spec: 'FR-001', tasks: '' }), {
    count: 0,
    links: [{ id: 'FR-001', text: undefined, tasks: [] }],
  })
})

test('Intake offers task review only for a prepared current revision without questions', () => {
  const documents = { questions: '', tasks: '- [ ] T001 Export FR-001', analysis: 'Check redaction.' }
  const run = { stage: 'specReview', specKit: { revisions: [{ documents }] } }
  assert.equal(nextAction(run), undefined)
  assert.equal(taskReviewAction(run), 'Review tasks')
  run.specKit.revisions.push({ documents: { ...documents, questions: 'Include names?' } })
  assert.equal(nextAction(run), undefined)
  assert.equal(runStatus(run), 'Open questions')
  run.specKit.revisions.push({ documents: { ...documents, tasks: '', analysis: '' } })
  assert.equal(nextAction(run), undefined)
  assert.equal(taskReviewAction(run), undefined)
})

test('Factory clarification answers require a deliberate choice for each question', () => {
  const questions = [
    { question: 'Which rows?', options: ['Selected', 'All'], recommendFirst: true },
    { question: 'Which format?', options: ['CSV', 'JSON'], recommendFirst: false },
  ]
  const draft = { index: 0, replies: {} }
  const answer = () => revisionFeedback(questions, draft)
  assert.equal(answer(), '')
  draft.replies[0] = { option: 0 }
  assert.equal(answer(), '')
  draft.replies[1] = { option: 'custom', custom: '  ' }
  assert.equal(answer(), '')
  draft.replies[1].custom = '  XLSX  '
  assert.equal(answer(), 'Which rows?\nSelected\n\nWhich format?\nXLSX')
  draft.replies[1].option = 1
  assert.equal(answer(), 'Which rows?\nSelected\n\nWhich format?\nJSON')
  draft.replies[1].option = 5
  assert.equal(answer(), '')
})

test('Skipped questions delegate decisions to the planner without inventing user answers', () => {
  const questions = [
    { question: 'Which rows?', options: ['Selected', 'All'], recommendFirst: true },
    { question: 'Which format?', options: ['CSV', 'JSON'], recommendFirst: false },
  ]
  const replies = { 0: { option: 'skipped' }, 1: { option: 'custom', custom: 'XLSX' } }
  const draft = { index: 1, replies }
  const partial = revisionFeedback(questions, draft)
  assert.match(partial, /Which rows\?\nSkipped\n\nWhich format\?\nXLSX$/)
  assert.match(partial, /## Assumptions/)
  assert.equal(revisionFeedback(questions, { ...draft, closed: true }), '')
  assert.equal(revisionFeedback(questions, { index: 0, replies: { 0: replies[0] } }), '')
  replies[1].option = 'skipped'
  const all = revisionFeedback(questions, draft)
  assert.match(all, /Which rows\?\nSkipped\n\nWhich format\?\nSkipped$/)
  assert.doesNotMatch(all, /Selected|CSV|XLSX/)
  const single = revisionFeedback(questions.slice(0, 1), draft)
  assert.match(single, /reasonable assumption/)
  assert.match(single, /Which rows\?\nSkipped$/)
  replies[0].option = 1
  assert.match(revisionFeedback(questions, draft), /Which rows\?\nAll\n\nWhich format\?\nSkipped$/)
})

test('Intake uses the five staged documents and compares consecutive revisions', () => {
  const documents = {
    research: 'a',
    spec: 'one\ntwo\n',
    plan: 'b',
    tasks: 'c',
    analysis: 'd',
    questions: 'Why?',
  }
  const kit = { revisions: [{ documents }] }
  assert.deepEqual(
    draftChanges(kit).map(({ path, added, removed }) => [path, added, removed]),
    [
      ['specs/001-span/research.md', 1, 0],
      ['specs/001-span/spec.md', 2, 0],
      ['specs/001-span/plan.md', 1, 0],
      ['specs/001-span/tasks.md', 1, 0],
      ['specs/001-span/analysis.md', 1, 0],
    ],
  )
  kit.revisions.push({ documents: { ...documents, spec: 'one\nthree\nfour\n', questions: '' } })
  const [file] = draftChanges(kit)
  assert.deepEqual([file.id, file.added, file.removed], ['spec', 2, 1])
  assert.deepEqual(
    file.chunks.map((c) => c.value),
    ['one\n', 'two\n', 'three\nfour\n'],
  )
  kit.revisions.push({ documents: { ...kit.revisions[1].documents, questions: 'Clarify?' } })
  assert.deepEqual(draftChanges(kit), [])
  assert.deepEqual(draftChanges({ revisions: [] }), [])
})

test('Only completed Intake results own revisions, even with skipped attempts and older drafts', () => {
  const turn = { role: 'intake', elapsedMs: 5, triageReply: true, output: 'Ready' }
  const task = { ...turn, output: 'Tasks' }
  const run = {
    turns: [turn, { ...turn, triageReply: false }, { ...turn, elapsedMs: null }, task],
    specKit: { revisions: [{}, {}, {}] },
  }
  assert.deepEqual(triageRevisions(run), [
    { turn, revision: 2 },
    { turn: task, revision: 3 },
  ])
  assert.deepEqual(triageRevisions({ turns: [], specKit: run.specKit }), [])
})

test('Intake reports unavailable optional guidance separately from failed reads', () => {
  const read = (path, error = 'This source path is unavailable.') => ({
    name: 'read_file',
    arguments: JSON.stringify({ path }),
    result: JSON.stringify({ error }),
    status: 'completed',
    outcome: 'failed',
  })
  const tools = [read('AGENTS.md'), read('./RULES.md'), read('.specify/memory/constitution.md')]
  const labels = triageActivity({ tools }).tools.map((tool) => toolSummary(tool, false))
  assert.equal(groupSummary(labels), '3 optional files unavailable')
  assert.equal(labels[0].text, 'Optional file unavailable · AGENTS.md')
  assert(labels.every((label) => !label.failure))
  assert.equal(tools[0].outcome, 'failed')
  for (const tool of [
    read('src/app.ts'),
    read('AGENTS.md', 'Permission denied'),
    { ...read('AGENTS.md'), name: 'write_file' },
    { ...read('AGENTS.md'), arguments: '{' },
  ]) {
    const [original] = triageActivity({ tools: [tool] }).tools
    assert.equal(original, tool)
    assert.equal(
      groupSummary([...labels, toolSummary(original, false)]),
      '3 optional files unavailable · 1 failed',
    )
  }
})

test('direct intake allows another open issue on the same checkout, never the active task', () => {
  const runs = [{ id: 'first', task: 'a', stage: 'coding', path: '/demo' }]
  const choices = intakeOptions(tickets, ['/demo'], '', {}, 'b')
  assert.equal(choices.task.id, 'b')
  assert.equal(choices.path, runs[0].path)
  const board = { runs, queue: [], runLimit: 2 }
  assert.match(capacity(board).duplicate('a'), /already running/)
  assert.equal(capacity(board).duplicate(choices.task.id), undefined)
  runs.push({ ...runs[0], id: 'second', task: 'b', stage: 'approving' })
  assert.equal(capacity(board).full, true)
  assert.equal(capacity(board).duplicate('c'), undefined)
  assert.match(capacity(board).blocked('c'), /free run slot/)
  board.queue.push({ task: 'c' })
  assert.match(capacity(board).duplicate('c'), /already queued/)
  assert.equal(capacity(board).duplicate('d'), undefined)
  runs[0].stage = 'specReview'
  assert.equal(capacity(board).blocked('a'), undefined)
  assert.match(capacity(board).blocked('b'), /already running/)
  assert.match(capacity(board).blocked('c'), /already queued/)
})

test('Intake saves only bounded display details for the matching completed tool', () => {
  const ticket = { id: 'ST-42', title: 'Release a seat' }
  const discovery = {
    kind: 'discovery',
    tickets: [ticket],
    total: 8,
    repositories: ['studio/seats'],
    repositoryCount: 2,
  }
  const draft = { kind: 'specification', ticket, repository: 'studio/seats', position: 2 }
  const context = { id: 'Extensions', title: 'Software factory', href: '#/factory?run=123' }
  const turn = { text: 'Plan this', sentAt: 10, spanMcp: true, tools: false, context }
  const input = {
    arguments: 'private request',
    result: 'private response',
    status: 'completed',
    outcome: 'success',
  }
  const search = { ...input, id: 'find', name: 'factory_discover_context', details: discovery }
  const spec = { ...input, id: 'generate', name: 'factory_generate_spec', details: draft }
  const response = applyEvent(applyEvent(undefined, { tool: search }), { tool: spec })
  const saved = JSON.stringify(savedTurn({ ...turn, response }))
  assert.doesNotMatch(saved, /private|arguments|result/)
  const loaded = restoredTurn(JSON.parse(saved))
  assert.deepEqual(
    loaded.response.tools.map((t) => t.details),
    [discovery, draft],
  )
  assert.deepEqual(savedTurn(loaded).response.activity, JSON.parse(saved).response.activity)
  const issue = { kind: 'issue', reason: 'changed' }
  const roundtrip = (tool) =>
    restoredTurn(
      JSON.parse(JSON.stringify(savedTurn({ ...turn, response: applyEvent(undefined, { tool }) }))),
    ).response.tools[0]
  assert.deepEqual(roundtrip({ ...spec, outcome: 'failed', details: issue }).details, issue)
  for (const tool of [
    { ...search, details: draft },
    { ...search, details: { ...discovery, tickets: Array(4).fill(ticket) } },
    { ...spec, details: { ...draft, repository: '/private/repo' } },
    { ...spec, details: { ...draft, position: 0 } },
    { ...spec, details: { ...draft, token: 'private' } },
    { ...spec, details: issue },
    { ...spec, status: 'running' },
    { ...spec, outcome: 'failed' },
    { ...spec, name: 'shell' },
  ])
    assert.equal(roundtrip(tool).details, undefined)
  const corrupted = JSON.parse(saved)
  corrupted.response.activity[0].details.tickets[0].description = 'private'
  assert.deepEqual(
    restoredTurn(corrupted).response.tools.map((t) => t.details),
    [undefined, draft],
  )
})

test('A legacy draft recovers only its own validated files and cannot recreate search results', () => {
  const tool = { arguments: '', status: 'completed', outcome: 'success' }
  const turn = {
    sentAt: 10,
    text: 'Plan',
    response: {
      messages: [],
      tools: [
        { ...tool, id: '1', name: 'factory_discover_context' },
        { ...tool, id: '2', name: 'factory_generate_spec' },
      ],
      components: [],
    },
  }
  const result = {
    id: 'worker',
    at: 50,
    elapsedMs: 20,
    reply: 'Ready',
    response: { tools: [], messages: [], components: [] },
  }
  const run = {
    task: 'ST-42',
    title: 'Release a seat',
    path: '/private/seats',
    turns: [30, 90].map((started) => ({
      role: 'intake',
      triageReply: true,
      started,
      elapsedMs: 20,
      output: 'Ready',
    })),
    specKit: {
      revisions: [
        { documents: { spec: 'v1', plan: 'first' } },
        { documents: { research: 'later', spec: 'v2' } },
      ],
    },
  }
  const project = (reply) =>
    triageTranscript([turn], [reply], run).messages[0].response.tools.map((t) => t[draftLink])
  assert.deepEqual(project(result), [
    undefined,
    {
      kind: 'linked',
      revision: 1,
      ready: true,
      files: ['spec', 'plan'],
      ticket: { id: 'ST-42', title: 'Release a seat' },
      repository: 'seats',
    },
  ])
  run.specKit.revisions[0].summary = true
  assert.equal(project(result)[1].summary, true)
  assert.deepEqual(project(result)[1].files, [])
  assert.deepEqual(project({ ...result, at: 110 }), [undefined, undefined])
  assert.equal(turn.response.tools[1].details, undefined)
})

test('Intake uses real step boundaries and only groups repeated reads within a step', () => {
  const read = {
    name: 'read_file',
    arguments: '{"path":"search.mjs"}',
    status: 'completed',
    outcome: 'success',
  }
  const tools = ['a', 'b', 'c'].map((id) => ({ id, ...read }))
  const activity = [
    { intakeStep: 'speckit-plan' },
    { tool: tools[0] },
    { tool: tools[1] },
    { intakeStep: 'speckit-analyze', taskCount: 10 },
    { tool: tools[2] },
  ]
  const run = { stage: 'planning', turns: [{ role: 'intake', activity }] }
  assert.equal(runStatus(run), 'Checking 10 tasks against the requirements')
  const shown = triageActivity({ tools }, JSON.parse(JSON.stringify(activity)))
  assert.deepEqual(
    shown.tools.map((t) => [t.groupTitle, t.repetitions]),
    [
      ['Implementation plan', 2],
      ['Coverage and consistency', undefined],
    ],
  )
  assert.equal(tools[0].repetitions, undefined)
  assert.equal(triageActivity({ tools }, []).tools[0].repetitions, 3)
  assert.equal(runStatus({ ...run, stage: 'failed' }), 'Failed')
})

test('Intake only treats the unavailable optional Spec Kit directory as non-blocking', () => {
  const missing = {
    name: 'list_files',
    arguments: '{"path":".specify/memory"}',
    status: 'completed',
    outcome: 'failed',
    result: '{"error":"This source path is unavailable."}',
  }
  const raw = [
    missing,
    { ...missing, result: '{"error":"Permission denied"}' },
    { ...missing, arguments: '{"path":"src"}' },
  ]
  const projected = triageActivity({ tools: raw }, [])
  const labels = projected.tools.map((t) => toolSummary(t, false))
  assert.equal(labels[0].text, 'Optional directory unavailable · .specify/memory')
  assert.deepEqual(
    labels.map((t) => t.failure),
    [undefined, 'failed', 'failed'],
  )
  assert.equal(missing.outcome, 'failed')
})

test('Intake presents a short task list and keeps the original approval documents intact', () => {
  const draft = {
    spec: 'FR-001 Count matches\nFR-002 Test it',
    plan: '# Internal\nBranch: demo\n## Summary\nCount matches.',
    tasks:
      '## Phase 1\n- [ ] T001 [US1] Count matches (FR-001)\n## Phase 2\n- [ ] T002 [Testing] Run tests (FR-002)',
  }
  assert.equal(reviewSummary(draft, 2), '2 tasks · 2 files · 2/2 requirements')
  assert.equal(planOverview(draft.plan), '## Plan\n\nCount matches.')
  assert.equal(taskOverview(draft.tasks), '- [ ] **T001** Count matches\n- [ ] **T002** [Testing] Run tests')
  assert.match(draft.tasks, /Phase 2/)
  assert.equal(taskOverview('Legacy task text'), 'Legacy task text')
})

test('Intake shows the approach, files and verification separately from reviewer-owned checks', () => {
  const full = [
    '# Implementation Plan',
    'Branch: sample',
    '## Summary',
    'Count matches.',
    '## Technical Context',
    'Temporary storage',
    '## Implementation steps',
    '- Record totals',
    '### Selected check',
    'Run `node --test`.',
    '## Requirements checklist',
    '- [ ] CHK001 Validate scope',
  ].join('\r\n')
  const plan = planOverview(full, ['search.mjs'])
  assert.match(plan, /Record totals/)
  assert.match(plan, /Files to change\*\*  \n`search.mjs`/)
  assert.match(plan, /Verification\*\*  \nRun `node --test`/)
  assert.doesNotMatch(plan, /Branch|Temporary storage|CHK001/)
  assert.equal(planOverview('Legacy plan\n## Requirements checklist\n- [ ] Review'), '## Plan\n\nLegacy plan')
  assert.equal(planOverview('# Existing plan\nKeep this'), '# Existing plan\nKeep this')
})

test('Inline task descriptions keep the work and leave long coverage lists in the source file', () => {
  const tasks = '- [ ] T001 Check errors for FR-001, FR-002, and FR-003: preserve error identity.'
  assert.equal(taskOverview(tasks), '- [ ] **T001** Check errors: preserve error identity.')
  const { links } = taskReview({ tasks, spec: 'FR-001 FR-002 FR-003' })
  assert.deepEqual(
    links.map((link) => link.tasks),
    [['T001'], ['T001'], ['T001']],
  )
})

test('Conversation and package generation have distinct statuses across reload', () => {
  const summary = { summary: true, documents: { questions: '' } }
  const run = { stage: 'specReview', specKit: { revisions: [summary] } }
  assert.equal(runStatus(run), 'Discussing the design')
  for (const [intakeStep, label] of [
    ['speckit-discussion', 'Considering your message'],
    ['speckit-package', 'Preparing the specification, plan and tasks'],
    ['speckit-breakdown', 'Preparing tasks for the agreed plan'],
  ]) {
    const planning = { ...run, stage: 'planning', turns: [{ role: 'intake', activity: [{ intakeStep }] }] }
    assert.equal(runStatus(JSON.parse(JSON.stringify(planning))), label)
  }
})
