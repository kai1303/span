import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { checkoutNodeId, conceptId } from '../src/domains/workspace/knowledgeMap.ts'
import { traceGraph } from '../src/domains/workspace/knowledgeTrace.ts'
import { projectKnowledge, knowledgeResults } from '../src/domains/workspace/search/knowledge.ts'
import { attachedTrace } from '../src/shell/agentEntities.ts'
import { knowledgeIndex } from '../src/domains/workspace/knowledgeIndex.ts'
import { checkoutChoices, checkoutLabel, intakeOptions } from '../src/domains/factory/intake.ts'
import { contributorRoute } from '../src/shell/contributorNavigation.ts'
import { readRoute } from '../src/shell/navigation.ts'

const git = { id: 'checkout-a', github: 'demo/widget', name: 'widget', sessions: [] }
const row = (kind, id, fields = {}) => ({ ...draftItem(kind), id, title: id, ...fields })

test('IC and EM open repository management in Integrations, including old settings bookmarks', () => {
  for (const route of [readRoute, contributorRoute]) {
    for (const link of ['#/integrations?view=repositories', '#/factory?settings=repositories']) {
      const { page } = route(link)
      assert.equal(page.key, 'integrations')
      assert.equal(page.repositorySettings, true)
    }
  }
})

test('local folders remain distinct and GitHub origins share a repository with linked services and PRs', () => {
  const project = knowledgeIndex()
  const task = row('issue', 'ticket', { labels: ['demo/widget#5'] })
  const service = row('service', 'service', { service: { repository: 'https://github.com/Demo/Widget.git' } })
  const other = row('service', 'unrelated', { service: { repository: 'another/widget' } })
  const inputs = [
    [task, service, other],
    [],
    undefined,
    'workspace',
    { now: 100000, pulls: [{ repo: 'demo/widget', number: 5, created: 1 }] },
  ]
  const local = { ...git, github: null }
  const copy = { ...local, id: 'checkout-b' }
  const registry = [git, { ...git, id: 'second-worktree' }, local, copy]
  const graph = project(...inputs, registry)
  const id = conceptId('repository', 'demo/widget')
  assert.equal(graph.all.filter((e) => e.type === 'repository').length, 3)
  assert.ok(graph.entries.has(checkoutNodeId(local)))
  assert.ok(graph.entries.has(checkoutNodeId(copy)))
  assert.notEqual(
    graph.entries.get(checkoutNodeId(local)).label,
    graph.entries.get(checkoutNodeId(copy)).label,
  )
  assert.equal(graph.entries.get(id).checkout, true)
  assert.equal(graph.neighbors.get('service').filter((n) => n.id === id).length, 1)
  assert.equal(
    graph.neighbors.get('unrelated').some((n) => n.id === id),
    false,
  )
  assert.ok(graph.neighbors.get(id).some((n) => graph.entries.get(n.id)?.type === 'pull request'))
  const removed = project(...inputs, [])
  assert.ok(removed.entries.has(id))
  assert.equal(removed.entries.get(id).checkout, undefined)
  assert.equal(removed.entries.has(checkoutNodeId(local)), false)
})

test('factory graph links visible tasks and approved specifications and drops stale or private links', () => {
  const project = knowledgeIndex()
  const task = row('issue', 'ticket')
  const registry = [{ ...git, sessions: [{ id: 'job', task: 'ticket', stage: 'review', approved: 2 }] }]
  const build = (items, repos) => project(items, [], undefined, 'workspace', undefined, repos)
  const graph = build([task], registry)
  const session = graph.all.find((e) => e.type === 'factory session')
  const spec = graph.all.find((e) => e.type === 'specification')
  assert.equal(session.factoryHref, '#/factory?run=job')
  assert.equal(spec.factoryHref, '#/factory?run=job&view=spec')
  assert.deepEqual(
    new Set(graph.neighbors.get(session.id).map((n) => n.id)),
    new Set([checkoutNodeId(git), task.id, spec.id]),
  )
  const hidden = build([row('growth', 'secret'), { ...task, sourceId: 'secret' }], registry)
  assert.equal(hidden.entries.has(session.id), false)
  assert.equal(hidden.entries.has(spec.id), false)
  assert.equal(build([task], registry).entries.has(session.id), true)
  assert.equal(build([task], []).entries.has(session.id), false)
})

test('intake uses exact repository identity and leaves duplicate worktrees for explicit selection', () => {
  const items = [row('issue', 'export', { title: 'CSV export', labels: ['Demo/Widget#11'] })]
  const origins = { '/one/widget': 'demo/widget', '/two/widget': 'another/widget' }
  assert.equal(intakeOptions(items, Object.keys(origins), 'CSV export', origins).path, '/one/widget')
  origins['/fork/widget'] = 'demo/widget'
  assert.equal(intakeOptions(items, Object.keys(origins), 'CSV export', origins).path, undefined)
})

test('intake offers selected GitHub repositories by slug and switches to a registered checkout after cloning', () => {
  const items = [row('issue', 'ticket', { labels: ['Example/Widget#23'] })]
  const board = {
    repositories: ['/old/widget', '/two/widget'],
    origins: { '/old/widget': 'example/widget', '/two/widget': 'other/widget' },
    available: ['example/widget'],
  }
  const remote = checkoutChoices(board)
  assert.deepEqual(remote.repositories, ['/two/widget', 'github:example/widget'])
  const chosen = intakeOptions(items, remote.repositories, 'ticket', remote.origins)
  assert.equal(chosen.path, 'github:example/widget')
  assert.match(checkoutLabel(chosen.path), /example\/widget · Clone from GitHub/)
  assert.equal(checkoutLabel('/two/widget'), '/two/widget')
  const local = checkoutChoices({ ...board, available: [] })
  assert.equal(intakeOptions(items, local.repositories, 'ticket', local.origins).path, '/old/widget')
})

test('Factory evidence connects requirements to a local branch and opens the matching stage', () => {
  const task = row('issue', 'ticket', { title: 'Export CSV' })
  const run = {
    id: 'alpha',
    task: task.id,
    stage: 'approved',
    approved: 2,
    requirements: [
      { id: 'FR-001', inTestPlan: true, inReview: false },
      { id: 'FR-002', inTestPlan: false, inReview: true },
    ],
    files: 2,
    check: 'node',
    checksPassed: true,
    review: 'passed',
    repairs: ['checking', 'verifying'],
    branch: 'span/alpha',
  }
  const project = knowledgeIndex()
  const build = (sessions, items = [task]) =>
    project(items, [], undefined, 'workspace', undefined, [{ ...git, sessions }])
  const graph = build([run, { ...run, id: 'beta', stage: 'review' }])
  const forRun = (type) => graph.all.filter((e) => e.type === type && e.factoryHref?.includes('run=alpha'))
  const [session] = forRun('factory session')
  assert.match(
    session.factorySummary,
    /Test plan mentions 1 of 2 requirement IDs. No reference found for FR-002/,
  )
  assert.match(
    session.factorySummary,
    /Review mentions 1 of 2 requirement IDs. No reference found for FR-001/,
  )
  const [requirement] = forRun('requirement')
  assert.equal(forRun('requirement').length, 2)
  assert.equal(graph.all.filter((e) => e.type === 'requirement').length, 4)
  assert.equal(requirement.group, 'Product')
  const [plan] = forRun('test plan')
  assert.equal(plan.factoryHref, '#/factory?run=alpha&view=plan')
  assert.deepEqual(
    graph.neighbors.get(requirement.id).map((n) => n.label),
    ['Specified in', 'Mentioned in test plan'],
  )
  assert.ok(graph.neighbors.get(forRun('requirement')[1].id).some((n) => n.label === 'Mentioned in review'))
  assert.equal(requirement.factoryHref, '#/factory?run=alpha&view=spec')
  assert.equal(forRun('automatic repair').length, 2)
  const [check] = forRun('test run')
  assert.equal(check.group, 'QA')
  assert.match(check.label, /Passed · Git \+ node --test/)
  assert.equal(check.factoryHref, '#/factory?run=alpha&view=checks')
  assert.equal(forRun('code review')[0].factoryHref, '#/factory?run=alpha&view=review')
  assert.equal(graph.all.filter((e) => e.type === 'branch').length, 1)
  const [branch] = forRun('branch')
  const path = traceGraph(graph, { mode: 'Path', from: requirement.id, to: branch.id, people: false })
  assert.deepEqual(
    path.steps.map((step) => graph.entries.get(step.id).type),
    ['specification', 'factory session', 'code change', 'branch'],
  )
  assert.ok(path.steps.every((step) => step.link.structured && !step.link.evidence.length))
  const hits = knowledgeResults(graph, projectKnowledge(graph), 'FR-001 export')
  assert.ok(hits.some(({ node }) => node === requirement))
  const source = {
    items: [task],
    page: readRoute('#/knowledge').page,
    graphNode: { id: check.id, label: check.label, page: readRoute('#/knowledge').page },
    repositories: [{ ...git, sessions: [run] }],
  }
  const trace = attachedTrace(source, 'What was checked?', []).snapshot
  assert.equal(trace.origin.href, check.factoryHref)
  const pinned = { ...source, graphNode: { ...source.graphNode, id: session.id } }
  assert.equal(
    attachedTrace(pinned, 'Which requirements?', []).snapshot.origin.factorySummary,
    session.factorySummary,
  )
  assert.ok(trace.path.length > 0 && trace.path.every((s) => s.source === 'Software Factory'))
  assert.throws(() => attachedTrace({ ...source, repositories: [] }, 'What was checked?', []), /no longer/)
  const hidden = build([run], [row('growth', 'private'), { ...task, sourceId: 'private' }])
  assert.equal(
    hidden.all.some((e) => e.factoryHref),
    false,
  )
  const draft = build([{ ...run, stage: 'specReview', approved: null, files: 0, repairs: [] }])
  assert.deepEqual(
    draft.all.filter((e) => e.factoryHref).map((e) => e.type),
    ['factory session'],
  )
  assert.equal(
    build([{ ...run, stage: 'discarded' }]).all.some((e) => e.factoryHref),
    false,
  )
})

test('Factory connects named passes and changed declarations while aggregating only visible repair feedback', () => {
  const run = {
    id: 'alpha',
    task: 'export',
    stage: 'review',
    approved: 1,
    files: 1,
    check: 'node',
    checksPassed: true,
    requirements: [
      { id: 'FR-001', inReview: true, inTestPlan: true, passingTest: true },
      { id: 'FR-002', inReview: true, inTestPlan: true },
    ],
    architecture: [
      { kind: 'component', name: 'CsvExport', change: 'edited' },
      { kind: 'api', name: 'POST /exports', change: 'added' },
    ],
    repairs: ['checking', 'verifying'],
    repairReasons: ['Assertion failure', 'Missing coverage'],
  }
  const sessions = [run, { ...run, id: 'beta', task: 'second' }, { ...run, id: 'private', task: 'secret' }]
  const project = knowledgeIndex()
  const rows = [
    row('issue', 'export'),
    row('issue', 'second'),
    row('issue', 'secret', { sourceId: 'missing' }),
  ]
  const graph = project(rows, [], undefined, 'workspace', undefined, [{ ...git, sessions }])
  const repository = graph.entries.get(checkoutNodeId(git))
  assert.match(repository.factorySummary, /2 of 2 visible Factory sessions/)
  assert.match(repository.factorySummary, /Assertion failure × 2/)
  assert.equal(graph.all.filter((e) => e.type === 'api').length, 1)
  const component = graph.all.find((e) => e.label === 'CsvExport')
  assert.equal(component.group, 'Architecture')
  assert.equal(graph.neighbors.get(component.id).length, 2)
  const req = graph.all.filter((e) => e.type === 'requirement' && e.factoryHref.includes('alpha'))
  assert.ok(graph.neighbors.get(req[0].id).some((n) => n.label === 'Passing test'))
  assert.ok(!graph.neighbors.get(req[1].id).some((n) => n.label === 'Passing test'))
  assert.match(
    graph.all.find((e) => e.type === 'factory session').factorySummary,
    /No passing test linked to FR-002/,
  )
  assert.equal(
    graph.all.some((e) => e.factoryHref?.includes('private')),
    false,
  )
  const isolated = project(rows, [], undefined, 'workspace', undefined, [
    { ...git, sessions: [run] },
    { ...git, id: 'b', github: 'another/widget', sessions: [sessions[1]] },
  ])
  assert.equal(isolated.all.filter((e) => e.type === 'api').length, 2)
})

test('Factory delivery requires a matching repository and commit or merged PR head, with explicit incident causality', () => {
  const commit = 'a'.repeat(40)
  const run = {
    id: 'job',
    stage: 'approved',
    approved: null,
    files: 1,
    task: 'ticket',
    branch: 'span/job',
    commit,
    created: 1000,
  }
  const registry = [{ ...git, sessions: [run] }]
  const task = row('issue', 'ticket')
  const service = row('service', 'svc', { service: { repository: 'https://github.com/demo/widget' } })
  const deployment = {
    serviceId: 'svc',
    at: 5000,
    revision: commit,
    environment: 'Production',
    outcome: 'Deployed',
  }
  const incident = { serviceId: 'svc', at: 6000, environment: 'Production', causedBy: 'deploy' }
  const build = knowledgeIndex()
  const pull = { repo: 'demo/widget', number: 9, head: commit, created: 2, merged: 4, sha: 'b'.repeat(40) }
  function trace(d = {}, i = {}, pulls = [], now = 7000) {
    const rows = [
      task,
      service,
      row('deployment', 'deploy', { deployment: { ...deployment, ...d } }),
      row('incident', 'outage', { incident: { ...incident, ...i } }),
    ]
    const model = build(rows, [], undefined, 'workspace', { now, pulls }, registry)
    return model.all.find((e) => e.type === 'factory session').factorySummary
  }
  assert.match(trace(), /1 matching production deployment.*1 linked incident/)
  assert.match(
    trace({ revision: '#9' }, {}, [pull, { ...pull, head: 'c'.repeat(40) }]),
    /No matching production/,
  )
  for (const change of [
    { revision: commit.slice(0, 7) },
    { at: 500 },
    { environment: 'Staging' },
    { outcome: 'Rolled back' },
    { serviceId: 'other' },
    { at: 9000 },
  ])
    assert.match(trace(change), /No matching production/)
  assert.match(trace({ revision: '#9' }, {}, [pull]), /1 matching production/)
  for (const change of [{ head: undefined }, { repo: 'other/widget' }, { merged: null }, { merged: 6 }])
    assert.match(trace({ revision: '#9' }, {}, [{ ...pull, ...change }]), /No matching production/)
  for (const change of [
    { causedBy: undefined },
    { serviceId: 'other' },
    { environment: 'Staging' },
    { at: 4999 },
  ])
    assert.match(trace({}, change), /0 linked incident/)
  assert.match(trace({}, {}, [], 5500), /0 linked incident/)
  assert.match(trace(), /1 linked incident/)
})

test('Factory lessons remain searchable after transcript expiry, with current visibility and local evidence', async () => {
  const { lessonHref } = await import('../src/domains/factory/lesson.ts')
  const { sourceDetails } = await import('../src/domains/factory/knowledge.ts')
  const commit = 'e'.repeat(40)
  const lesson = {
    session: 'initial',
    ticket: 'export',
    commit,
    declarations: [{ name: 'CsvExport', change: 'added' }],
    lesson: {
      completedAt: 500,
      check: 'patch',
      observation: 'Quoted delimiters need a round trip check.',
      repairs: ['Missing coverage'],
      passing: [],
      gaps: ['FR-001'],
    },
  }
  const session = {
    id: 'initial',
    task: 'export',
    stage: 'approved',
    files: 1,
    check: 'patch',
    checksPassed: true,
    branch: 'span/initial',
    commit,
  }
  const task = row('issue', 'export')
  const build = knowledgeIndex()
  const project = (row, sessions) =>
    build([row], [], undefined, 'workspace', undefined, [{ ...git, lessons: [lesson], sessions }])
  const graph = project(task, [session])
  const node = graph.all.find((e) => e.type === 'factory lesson')
  assert.equal(node.factoryHref, '#/factory?run=initial&view=knowledge')
  assert.equal(lessonHref(lesson.session), '#/knowledge?node=' + encodeURIComponent(node.id))
  assert.equal(sourceDetails({ ...lesson, title: 'Export' }).href, lessonHref(lesson.session))
  assert.match(node.factorySummary, /No tests run by Factory/)
  assert.match(node.factorySummary, /No passing test linked · FR-001/)
  assert.deepEqual(
    graph.neighbors
      .get(node.id)
      .map((n) => n.label)
      .sort(),
    [
      'Applies to repository',
      'Check evidence',
      'Created by task',
      'Learned from session',
      'Recorded at commit',
    ],
  )
  const archived = project(task, [])
  assert.equal(archived.entries.get(node.id).factoryHref, undefined)
  assert.equal(
    knowledgeResults(archived, projectKnowledge(archived), 'quoted delimiters')[0].node.id,
    node.id,
  )
  assert.equal(project({ ...task, sourceId: 'missing' }, []).entries.has(node.id), false)
  assert.equal(project({ ...task, status: 'Canceled' }, []).entries.has(node.id), false)
})

test('Factory lessons link each consuming task once and keep only visible reports and valid run links', async () => {
  const { reportLabel } = await import('../src/domains/factory/knowledge.ts')
  const coding = { role: 'coding', attempt: 0, action: 'Added quoted fields.' }
  const plan = { role: 'testing', attempt: 1, testPlan: true, action: 'Planned a round trip.' }
  const lesson = {
    session: 'approved',
    ticket: 'origin',
    declarations: [],
    commit: 'd'.repeat(40),
    lesson: { completedAt: 9, check: 'patch', passing: [], gaps: [], repairs: [] },
    uses: [
      { session: 'recent', ticket: 'csv', reports: [coding, plan] },
      { session: 'past', ticket: 'csv', reports: [plan] },
      { session: 'older', ticket: 'export', reports: [coding] },
      { session: 'self', ticket: 'origin', reports: [coding] },
      { session: 'read', ticket: 'read', reports: [] },
      { session: 'wrong', ticket: 'read', reports: [coding] },
    ],
  }
  const sessions = [
    { id: 'recent', task: 'csv', stage: 'review' },
    { id: 'wrong', task: 'csv', stage: 'review' },
  ]
  const registry = [{ ...git, sessions, lessons: [lesson] }]
  const build = knowledgeIndex()
  const project = (fields = {}) =>
    build(
      ['origin', 'csv', 'read', 'export'].map((id) => row('issue', id, id === 'export' ? fields : {})),
      [],
      undefined,
      'workspace',
      undefined,
      registry,
    )
  const model = project()
  const node = model.all.find((e) => e.type === 'factory lesson')
  assert.equal(node.lesson.creator, 'origin')
  assert.deepEqual([...node.lesson.consumers.keys()], ['csv', 'export'])
  assert.equal(model.neighbors.get('origin').find((n) => n.id === node.id).label, 'Created lesson')
  assert.equal(model.neighbors.get('csv').find((n) => n.id === node.id).label, 'Used lesson')
  assert.equal(model.neighbors.get(node.id).filter((n) => n.label === 'Used by task').length, 2)
  const [live, past] = node.lesson.consumers.get('csv')
  assert.equal(live.href, '#/factory?run=recent&view=knowledge&stage=coding&attempt=0')
  assert.equal(past.href, undefined)
  assert.equal(reportLabel(live.reports[1]), 'Test plan · Repair 1')
  assert.equal(live.reports[0].action, coding.action)
  for (const fields of [{ status: 'Canceled' }, { sourceId: 'hidden' }]) {
    const changed = project(fields)
    assert.equal(changed.entries.get(node.id).lesson.consumers.has('export'), false)
    assert.equal(
      changed.neighbors.get(node.id).some((n) => n.id === 'export'),
      false,
    )
    assert.equal(project().entries.get(node.id).lesson.consumers.size, 2)
  }
})

test('lesson results count one approved use per visible task and separate failure from negative evidence', async () => {
  const { lessonResult, lessonResults, useEvidence } = await import('../src/domains/factory/lesson.ts')
  const use = (ticket, session, stage, result, check = 'node') => ({
    ticket,
    session,
    reports: [{ role: 'testing', attempt: 1, action: 'Covered the boundary.' }],
    outcome: {
      stage,
      check,
      repairs: 1,
      assessment: result && { result, reason: 'The boundary assertion passed.', testLine: 3 },
    },
  })
  const good = use('one', '1', 'approved', 'helped')
  const bad = use('two', '2', 'approved', 'didNotHelp')
  const failed = use('three', '3', 'failed', 'didNotHelp')
  const patch = use('four', '4', 'approved', 'helped', 'patch')
  const pending = use('five', '5', 'checking')
  const older = use('one', '6', 'approved', 'didNotHelp')
  assert.equal(lessonResult([good, older]), 'helped')
  assert.equal(lessonResult([patch, good]), 'unclear')
  assert.equal(lessonResult([pending, good]), 'helped')
  assert.equal(lessonResult([failed]), 'unclear')
  assert.equal(useEvidence(failed.outcome).label, 'Unclear')
  assert.equal(useEvidence(bad.outcome).label, 'Didn’t help')
  assert.equal(useEvidence(pending.outcome).label, 'Pending')
  assert.match(useEvidence(good.outcome).detail, /passed after 1 repair · Check log line 3/)
  assert.match(useEvidence(patch.outcome).detail, /No tests ran/)
  const lesson = {
    ticket: 'origin',
    session: 'source',
    commit: 'a'.repeat(40),
    declarations: [],
    lesson: { check: 'patch', passing: [], repairs: [], gaps: [] },
    uses: [pending, good, bad, failed, patch, older],
  }
  const build = knowledgeIndex()
  const repos = [{ ...git, lessons: [lesson] }]
  const project = (hidden = false) =>
    build(
      ['origin', 'one', 'two', 'three', 'four', 'five'].map((id) =>
        row('issue', id, hidden && id === 'two' ? { sourceId: 'private' } : {}),
      ),
      [],
      undefined,
      'workspace',
      undefined,
      repos,
    )
  const graph = project()
  const node = graph.all.find((e) => e.type === 'factory lesson')
  assert.equal(lessonResults(node.lesson.consumers), '1 helped · 1 didn’t help · 2 unclear · 1 pending')
  assert.equal(graph.neighbors.get('one').find((n) => n.id === node.id).label, 'Helpful lesson')
  assert.equal(graph.neighbors.get('two').find((n) => n.id === node.id).label, 'Unhelpful lesson')
  assert.equal(graph.neighbors.get('three').find((n) => n.id === node.id).label, 'Used lesson')
  assert.equal(
    lessonResults(project(true).entries.get(node.id).lesson.consumers),
    '1 helped · 0 didn’t help · 2 unclear · 1 pending',
  )
})

test('replacements link approved lessons in both directions and disappear with hidden evidence', async () => {
  const { lessonId } = await import('../src/domains/factory/lesson.ts')
  const use = (ticket, session) => ({
    ticket,
    session,
    reports: [{ role: 'review', attempt: 0, action: 'Checked the assertion.' }],
    outcome: {
      stage: 'approved',
      check: 'node',
      repairs: 0,
      assessment: { result: 'didNotHelp', reason: 'The assertion missed a boundary.', testLine: 2 },
    },
  })
  const lesson = {
    session: 'original',
    ticket: 'origin',
    commit: 'a'.repeat(40),
    declarations: [],
    lesson: { observation: 'Check the example.', check: 'patch', passing: [], repairs: [], gaps: [] },
    uses: [use('second', 'run2'), use('first', 'run1')],
    decision: { sessions: ['run2', 'run1'], replacement: 'run2' },
  }
  const successor = {
    session: 'run2',
    ticket: 'second',
    commit: 'b'.repeat(40),
    declarations: [],
    lesson: { observation: 'Exercise the real handler.', check: 'node', passing: [], repairs: [], gaps: [] },
  }
  const build = knowledgeIndex()
  const project = (previous, fields = {}, next = [successor]) =>
    build(
      ['origin', 'first', 'second'].map((id) => row('issue', id, id === 'first' ? fields : {})),
      [],
      undefined,
      'workspace',
      undefined,
      [{ ...git, lessons: [previous, ...next] }],
    )
  const graph = project(lesson)
  const original = lessonId('original')
  const corrected = lessonId('run2')
  assert.match(graph.entries.get(original).label, /Replaced lesson/)
  assert.match(graph.entries.get(original).factorySummary, /correction tested/)
  assert.equal(graph.neighbors.get(original).find((n) => n.id === corrected).label, 'Replaced by')
  assert.equal(graph.neighbors.get(corrected).find((n) => n.id === original).label, 'Corrects lesson')
  for (const hidden of [
    project(lesson, { sourceId: 'private' }),
    project(lesson, { status: 'Canceled' }),
    project(lesson, {}, []),
  ]) {
    assert.equal(hidden.entries.get(original).lesson.decision, undefined)
    assert.doesNotMatch(hidden.entries.get(original).factorySummary, /correction tested/)
    assert.equal(
      hidden.neighbors.get(original).some((n) => n.id === corrected),
      false,
    )
  }
  const retired = project({ ...lesson, decision: { sessions: ['run2', 'run1'] } })
  assert.match(retired.entries.get(original).label, /Retired lesson/)
  assert.match(retired.entries.get(original).factorySummary, /skips this lesson/)
  assert.equal(
    retired.neighbors.get(original).some((n) => n.id === corrected),
    false,
  )
})

test('lesson comparisons use one clear assessment per task and distinguish missing evidence from zero', async () => {
  const { compareLessons } = await import('../src/domains/factory/lesson.ts')
  const use = (result, stage = 'approved', check = 'node') => ({
    outcome: { stage, check, assessment: result && { result, testLine: 2, reason: 'Verified the value.' } },
  })
  const yes = use('helped')
  const no = use('didNotHelp')
  const group = (...cases) => new Map(cases.map((row, i) => [String(i), Array.isArray(row) ? row : [row]]))
  const old = group(no, no, yes, yes)
  const empty = compareLessons(old, group())
  assert.equal(empty.original.percent, 50)
  assert.equal(empty.replacement.percent, null)
  assert.equal(empty.change, null)
  assert.equal(empty.trend, 'waiting')
  const partial = compareLessons(
    old,
    group(
      [yes, no],
      [use(null), yes],
      use('helped', 'approved', 'patch'),
      use('helped', 'checking'),
      use('didNotHelp', 'failed'),
    ),
  )
  assert.equal(partial.trend, 'waiting')
  assert.deepEqual(partial.replacement, {
    helped: 1,
    didNotHelp: 0,
    unclear: 3,
    pending: 1,
    assessed: 1,
    percent: 100,
  })
  const higher = compareLessons(old, group(yes, yes, no, yes))
  assert.equal(higher.trend, 'higher')
  assert.equal(higher.change, 25)
  assert.match(higher.summary, /25 percentage points higher/)
  const lower = compareLessons(old, group(no, no))
  assert.equal(lower.trend, 'lower')
  assert.equal(lower.replacement.percent, 0)
  assert.equal(lower.change, -50)
  assert.equal(compareLessons(old, group(no, yes)).trend, 'same')
  assert.equal(compareLessons(group(no, yes, yes), group(yes, no, yes, yes, yes, no)).trend, 'same')
})

test('graph compares each adjacent lesson pair from both sides and rechecks visible outcomes on refresh', async () => {
  const { lessonId } = await import('../src/domains/factory/lesson.ts')
  const use = (ticket, result = 'didNotHelp') => ({
    ticket,
    session: 'run-' + ticket,
    reports: [{ role: 'testing', attempt: 0, action: 'Checked the result.' }],
    outcome: {
      stage: 'approved',
      check: 'node',
      repairs: 0,
      assessment: { result, testLine: 2, reason: 'Verified return.' },
    },
  })
  const make = (ticket, uses, replacement) => ({
    session: 'run-' + ticket,
    ticket,
    commit: 'a'.repeat(40),
    declarations: [],
    lesson: { check: 'node', passing: [], repairs: [], gaps: [] },
    uses,
    decision: replacement && {
      sessions: uses.slice(0, 2).map((u) => u.session),
      replacement: 'run-' + replacement,
    },
  })
  const original = make('a', [use('b'), use('d'), use('e', 'helped')], 'b')
  const middle = make('b', [use('c'), use('f')], 'c')
  const newest = make('c', [use('g', 'helped'), use('h', 'helped')])
  const build = knowledgeIndex()
  const project = (changed = {}, last = newest) =>
    build(
      [...'abcdefgh'].map((id) => row('issue', id, changed[id])),
      [],
      undefined,
      'workspace',
      undefined,
      [{ ...git, lessons: [last, middle, original] }],
    )
  const id = (name) => lessonId('run-' + name)
  const comparisons = (graph, name) => graph.entries.get(id(name)).lesson.comparisons
  const first = project()
  const pairs = comparisons(first, 'b')
  assert.equal(pairs.size, 2)
  assert.equal(pairs.get(id('a')).trend, 'lower')
  assert.equal(pairs.get(id('a')).original.assessed, 3)
  assert.equal(pairs.get(id('c')).trend, 'higher')
  assert.equal(pairs.get(id('c')).change, 100)
  assert.equal(comparisons(first, 'c').get(id('b')), pairs.get(id('c')))
  const hidden = project({ h: { sourceId: 'missing' } })
  assert.equal(comparisons(hidden, 'b').get(id('c')).trend, 'waiting')
  assert.equal(comparisons(hidden, 'b').get(id('c')).replacement.assessed, 1)
  const canceled = project({ f: { status: 'Canceled' } })
  assert.equal(comparisons(canceled, 'b').has(id('c')), false)
  assert.equal(comparisons(canceled, 'c').size, 0)
  const updated = project({}, make('c', [use('h'), use('g', 'helped')]))
  assert.equal(comparisons(updated, 'b').get(id('c')).change, 50)
})

test('rollback explains both versions with the visible evidence at restoration, excluding later uses', async () => {
  const { lessonId, lessonSummary } = await import('../src/domains/factory/lesson.ts')
  const use = (ticket, result = 'didNotHelp') => ({
    ticket,
    session: 'run-' + ticket,
    reports: [{ role: 'testing', attempt: 0, action: 'Checked behavior.' }],
    outcome: { stage: 'approved', check: 'node', repairs: 0, assessment: { result, testLine: 2 } },
  })
  const rollback = {
    original: 'run-a',
    replacement: 'run-b',
    before: { sessions: ['run-b', 'run-c', 'run-d'], helped: 1 },
    after: { sessions: ['run-e', 'run-f'], helped: 0 },
  }
  const make = (ticket, uses) => ({
    session: 'run-' + ticket,
    ticket,
    commit: 'a'.repeat(40),
    declarations: [],
    lesson: { check: 'node', passing: [], repairs: [], gaps: [] },
    uses,
    rollbacks: [rollback],
  })
  const original = make('a', [use('g', 'helped'), use('b'), use('c'), use('d', 'helped')])
  const failed = make('b', [use('e'), use('f')])
  const build = knowledgeIndex()
  const project = (changed = {}, repos = [{ ...git, lessons: [failed, original] }]) =>
    build(
      [...'abcdefg'].map((id) => row('issue', id, changed[id])),
      [],
      undefined,
      'workspace',
      undefined,
      repos,
    )
  const graph = project()
  const before = lessonId('run-a')
  const after = lessonId('run-b')
  const restored = graph.entries.get(before)
  const rejected = graph.entries.get(after)
  assert.match(restored.label, /Restored lesson/)
  assert.match(rejected.label, /Rolled-back lesson/)
  assert.match(lessonSummary(failed), /Replacement rolled back/)
  assert.match(restored.factorySummary, /replacement helped 0 of 2 tasks. The original helped 1 of 3/)
  assert.equal(graph.neighbors.get(after).find((n) => n.id === before).label, 'Restored original')
  const result = restored.lesson.comparisons.get(after)
  assert.equal(result, rejected.lesson.comparisons.get(before))
  assert.equal(result.summary, 'Replacement 33.3 percentage points lower')
  assert.equal(result.original.assessed, 3)
  assert.equal(restored.lesson.consumers.size, 4)
  assert.equal(restored.lesson.rollbackEvidence.has('run-g'), false)
  assert.deepEqual([...rejected.lesson.rollbackEvidence], rollback.after.sessions)
  for (const hidden of [
    project({ d: { sourceId: 'private' } }),
    project({ f: { status: 'Canceled' } }),
    project({}, [
      { ...git, lessons: [original] },
      { ...git, github: 'other/repo', lessons: [failed] },
    ]),
    project({}, [{ ...git, lessons: [original, { ...failed, uses: [use('e', 'helped'), use('f')] }] }]),
  ]) {
    for (const id of [before, after]) {
      const node = hidden.entries.get(id)
      assert.equal(node.lesson.comparisons.size, 0)
      assert.equal(node.lesson.rollbackEvidence, undefined)
      assert.doesNotMatch(node.factorySummary, /restored|rolled back/)
    }
  }
})
