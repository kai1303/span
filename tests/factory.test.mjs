import test from 'node:test'
import { radialLayout } from '../src/design-system/radialLayout.ts'
import { mapFlow } from '../src/design-system/mapFlow.ts'
import assert from 'node:assert/strict'
import {
  active,
  capacity,
  liveUpdates,
  mergeBoard,
  mergeEvent,
  nextAction,
  recoveryVisit,
  reviewFeedback,
  runStatus,
  changedLines,
  codingDiscussion,
  sessionTrace,
  stageIndex,
  stages,
  testingDiscussion,
  visitActivity,
  visitChatId,
  visitReply,
  visitTurns,
} from '../src/domains/factory/model.ts'
import { checkSummary, testingEvidence } from '../src/domains/factory/checkSummary.ts'
import { handoffs, replayDuration, sampleFactory, sampleSessions } from '../src/domains/factory/example.ts'
import { conversationAge, conversationRows } from '../src/domains/factory/conversations.ts'
import { readRoute, sidebarLinks } from '../src/shell/navigation.ts'
import { contributorRoute, contributorLinks } from '../src/shell/contributorNavigation.ts'

test('factory extension preserves role-specific links and run selection', () => {
  for (const links of [sidebarLinks, contributorLinks])
    assert.ok(links('Extensions').some((l) => l.path === 'factory'))
  for (const route of [readRoute, contributorRoute]) {
    const { page, id } = route('#/factory?run=abc')
    assert.equal(page.extensionQuery, 'run=abc')
    assert.equal(page.group, 'Extensions')
    assert.equal(id, undefined)
  }
  assert.equal(contributorRoute('#/infrastructure').page.key, 'home')
})
test('review shows only patch line changes and pending stages lock the runner', () => {
  const [run] = sampleFactory(1000000000).runs
  assert.deepEqual(changedLines(run.patch), { files: 1, added: 5, removed: 1 })
  for (const stage of ['preparing', 'coding', 'checking', 'approving']) assert.ok(active({ stage }))
  for (const stage of ['failed', 'cancelled', 'discarded', 'approved', 'review'])
    assert.ok(!active({ stage }))
})

test('interrupted runs stay at their last stage', () => {
  const run = sampleFactory(1000).runs[0]
  for (const stage of ['failed', 'cancelled']) {
    assert.equal(stageIndex({ ...run, stage, base: '' }), 0)
    assert.equal(stageIndex({ ...run, stage }), 1)
    assert.equal(stageIndex({ ...run, stage, events: ['Inspecting changes and running checks'] }), 2)
  }
  assert.equal(stageIndex({ ...run, stage: 'discarded' }), -1)
})

test('each handoff keeps earlier visits and only adds links within its session', () => {
  const { runs } = sampleFactory(100000)
  const initial = sampleSessions(runs)
  assert.equal(initial[0].patch, runs[0].patch)
  let before = sessionTrace(initial)
  assert.equal(new Set(before.visits.map((v) => v.stage.name)).size, stages.length)
  for (const { at } of handoffs) {
    const next = sessionTrace(sampleSessions(runs, at))
    const byId = new Map(next.visits.map((v) => [v.id, v]))
    assert.equal(byId.size, next.visits.length)
    for (const v of before.visits) assert.equal(byId.get(v.id).slot, v.slot)
    for (const link of next.links) {
      const from = byId.get(link.from),
        to = byId.get(link.to)
      assert.equal(from.run.id, to.run.id)
      assert.equal(from.index + 1, to.index)
    }
    before = next
  }
  assert.equal(before.count, 18)
  assert.equal(before.visits.length, 89) // One pinned example remains in review.
  assert.equal(before.links.length, 89 - 18)
  assert.ok(handoffs.at(-1).at + 3190 < replayDuration)
  assert.equal(runs.length, 2)
})

test('a snapshot reconstructs only the stages reached by each run, including interrupted work', () => {
  const [run] = sampleFactory(10000).runs
  const trace = sessionTrace([
    run,
    { ...run, id: 'retry', stage: 'failed', events: ['Inspecting changes and running checks'] },
    { ...run, id: 'removed', stage: 'discarded' },
  ])
  assert.deepEqual(
    trace.visits.map((v) => v.id),
    ['example-482:0', 'example-482:1', 'example-482:2', 'example-482:3', 'retry:0', 'retry:1', 'retry:2'],
  )
  assert.equal(trace.links.length, 5)
  assert.deepEqual(
    trace.visits.filter((v) => v.current).map((v) => v.id),
    ['example-482:3', 'retry:2'],
  )
  const returned = sessionTrace([{ ...run, error: 'Branch already exists.' }])
  assert.equal(returned.visits.length, 5)
  assert.equal(returned.visits.find((v) => v.current).stage.name, 'Review')
})

test('a middle visit opens the five ordered columns without inventing later stages', () => {
  const [run] = sampleFactory(10000).runs
  const { visits, links } = sessionTrace([run, { ...run, id: 'other', stage: 'coding' }])
  const nodes = visits.map((v) => ({ id: v.id, group: v.stage.name, label: v.run.title, branch: 'Visits' }))
  const names = stages.map((s) => s.name)
  const focus = {
    title: run.title,
    stages: names,
    ids: visits.filter((v) => v.run.id === run.id).map((v) => v.id),
    relations: new Map(),
  }
  for (const width of [350, 1100]) {
    const flow = mapFlow(nodes, links, focus, width, 600, 1)
    assert.deepEqual(
      flow.headers.map((h) => h.label),
      names,
    )
    assert.deepEqual(
      flow.columns.map((c) => c.length),
      [2, 2, 1, 1, 0],
    )
    assert.deepEqual(
      flow.lanes.map((lane) => lane.direct),
      [true, true, true, false],
    )
    for (const v of visits) assert.equal(flow.positions.get(v.id).level, v.index)
  }
})

test('sparse visits pack inside the colored arc and spread around a landing gap', () => {
  const rows = [17, 0, 8, 6].map((index) => ({
    id: String(index),
    group: 'Testing',
    branch: 'Visits',
    label: 'Run',
    visitOrder: index,
  }))
  const before = radialLayout(rows, stages, new Set(['8']))
  const after = radialLayout(rows, stages)
  const center = before.hubs[2].hub.angle
  const offset = (ring, id) => ring.positions.get(id).angle - center
  assert.equal(before.hubs[2].visible, 3)
  assert.equal(after.hubs[2].visible, 4)
  const pitch = offset(before, '17')
  assert.ok(Math.abs(offset(before, '0') + pitch) < 1e-9)
  assert.ok(Math.abs(offset(before, '6')) < 1e-9)
  assert.ok(Math.abs(offset(before, '8') - pitch / 2) < 1e-9)
  const nextPitch = offset(after, '8') * 2
  assert.ok(offset(after, '17') > pitch)
  for (const [i, id] of ['0', '6', '8', '17'].entries()) {
    assert.ok(Math.abs(offset(after, id) - (i - 1.5) * nextPitch) < 1e-9)
  }
})

test('each stage keeps growing independently beyond the example session count', () => {
  const rows = Array.from({ length: 1000 }, (_, visitOrder) => ({
    id: String(visitOrder),
    label: 'Run',
    group: 'Intake',
    branch: 'Visits',
    visitOrder,
  }))
  const coding = { ...rows[0], id: '0:1', group: 'Coding' }
  const layout = (count) => radialLayout([...rows.slice(0, count), coding], stages)
  const empty = layout(0)
  let previous = empty.hubs[0].fraction
  assert.equal(previous, 0)
  for (const count of [1, 2, 17, 18, 19, 100, 999, 1000]) {
    const ring = layout(count)
    const [intake, other] = ring.hubs
    assert.ok(intake.fraction > previous && intake.fraction < 1)
    assert.equal(other.fraction, empty.hubs[1].fraction)
    assert.equal(intake.hub.angle, empty.hubs[0].hub.angle)
    assert.equal(new Set([...ring.positions.values()].map((p) => p.angle)).size, count + 1)
    previous = intake.fraction
  }
})

test('Spec Kit keeps drafts in Intake until approval and checks coverage in Review', () => {
  const [run] = sampleFactory(1000).runs
  for (const stage of ['planning', 'specReview', 'preparing']) {
    assert.equal(stageIndex({ ...run, stage }), 0)
    assert.equal(active({ ...run, stage }), stage !== 'specReview')
  }
  const drafting = { ...run, specKit: { ...run.specKit, approved: null }, stage: 'failed' }
  assert.equal(stageIndex(drafting), 0)
  assert.deepEqual(
    sessionTrace([drafting]).visits.map((v) => v.index),
    [0],
  )
  assert.equal(stageIndex({ ...run, stage: 'verifying' }), 3)
  assert.equal(active({ ...run, stage: 'verifying' }), true)
  assert.equal(sampleSessions([run], 0).filter((r) => r.specKit).length, 1)
})

test('Testing summarizes the runner without exposing a command in the collapsed row', () => {
  const result = (log, failed = false) => checkSummary('node', log, false, failed)
  assert.equal(result('ℹ tests 3\nℹ pass 3\nℹ fail 0').label, '3 tests passed')
  assert.equal(result('# pass 1\n# skipped 2').label, '1 test passed · 2 skipped')
  assert.equal(result('# pass 0\n# skipped 1').label, '1 test skipped')
  assert.equal(result('# pass 2\n# fail 1', true).label, '1 test failed')
  assert.equal(result('# pass 1', true).label, 'Test run stopped')
  assert.equal(result('ℹ tests 0\nℹ pass 0', true).label, 'No tests found')
  assert.equal(checkSummary('npm', '', true, false).label, 'Running tests…')
  assert.equal(checkSummary('patch', '', false, false).label, 'Patch check passed')
})

test('Testing replies use evidence from their own verification turn only', () => {
  const [run] = sampleFactory(10000).runs
  const failed = {
    role: 'testing',
    activity: [{ tool: { id: 'span-node_test', status: 'interrupted', result: '# fail 1' } }],
  }
  const rerun = {
    role: 'testing',
    userMessage: true,
    activity: [{ tool: { id: 'span-node_test', status: 'completed', result: 'ℹ pass 3' } }],
  }
  assert.equal(testingEvidence(run, failed).summary.label, '1 test failed')
  assert.equal(testingEvidence(run, rerun).summary.label, '3 tests passed')
  assert.equal(testingEvidence(run, { ...rerun, discussion: true }), undefined)
  assert.equal(testingEvidence(run, { ...rerun, testPlan: true }), undefined)
  assert.equal(testingEvidence(run, { ...rerun, activity: [] }), undefined)
  assert.equal(testingEvidence(run, { ...rerun, role: 'review' }), undefined)
})

test('each dot keeps its chat and the result of its own attempt', () => {
  const run = {
    ...sampleFactory(10000).runs[0],
    id: 'ae87dc4b-3964-43be-b1d5-7ca50bf3918e',
    stage: 'review',
    summary: 'Second implementation',
    repairs: [{ from: 'checking', summary: 'Initial change' }],
  }
  const { visits } = sessionTrace([run])
  const ids = visits.map(visitChatId)
  assert.equal(new Set(ids).size, visits.length)
  assert.ok(
    ids.every((id) => /^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)),
  )
  const earlier = sessionTrace([{ ...run, stage: 'checking', repairs: [] }])
  assert.deepEqual(earlier.visits.map(visitChatId), ids.slice(0, 3))
  assert.equal(visitReply(visits[1]), 'Initial change')
  assert.match(visitReply(visits[2]), /failed/)
  assert.equal(visitReply(visits[3]), 'Second implementation')
  assert.match(visitReply(visits[4]), /passed/)
})

test('test and review repairs preserve every visit, backward handoff and current dot', () => {
  const [run] = sampleFactory(10000).runs
  const repairs = [{ from: 'checking' }, { from: 'verifying' }]
  const coding = sessionTrace([{ ...run, stage: 'coding', repairs: repairs.slice(0, 1) }])
  const final = sessionTrace([{ ...run, stage: 'review', repairs }])
  assert.deepEqual(
    coding.visits.map((v) => v.index),
    [0, 1, 2, 1],
  )
  assert.deepEqual(
    coding.visits.map((v) => v.id),
    final.visits.slice(0, 4).map((v) => v.id),
  )
  assert.deepEqual(
    final.visits.map((v) => v.index),
    [0, 1, 2, 1, 2, 3, 1, 2, 3],
  )
  assert.equal(final.visits.filter((v) => v.current).length, 1)
  assert.equal(final.visits.at(-1).caption, 'Repair 2')
  assert.deepEqual(
    final.links,
    final.visits.slice(1).map((v, i) => ({ from: final.visits[i].id, to: v.id })),
  )
  const stopped = sessionTrace([{ ...run, repairs, stage: 'failed', stoppedAt: 'coding' }])
  assert.equal(stopped.visits.at(-1).index, 1)
  assert.equal(stopped.visits.filter((v) => v.current).length, 1)
  const nodes = final.visits.map((v) => ({
    id: v.id,
    group: v.stage.name,
    label: run.title,
    branch: 'Visits',
  }))
  const flow = mapFlow(
    nodes,
    final.links,
    {
      title: run.title,
      stages: stages.map((s) => s.name),
      ids: nodes.map((n) => n.id),
      relations: new Map(),
    },
    1100,
    600,
    1,
  )
  assert.equal(flow.lanes.length, 8)
  assert.deepEqual(
    flow.columns.map((c) => c.length),
    [1, 3, 3, 2, 0],
  )
})

test('the conversation list uses the exact ring visits and groups by local day and latest turn', () => {
  const now = new Date(2026, 11, 29, 8, 45).getTime()
  const [example] = sampleFactory(now).runs
  const yesterday = new Date(2026, 11, 28, 23, 59).getTime()
  const earlier = new Date(2026, 11, 27, 16).getTime()
  const run = {
    ...example,
    created: earlier,
    turns: [
      { role: 'coding', attempt: 0, started: yesterday, elapsedMs: 1000 },
      { role: 'testing', attempt: 0, started: yesterday, elapsedMs: 120000 },
    ],
  }
  const { visits } = sessionTrace([run])
  const rows = conversationRows(visits, now, '')
  assert.deepEqual(
    rows.map((r) => r.heading),
    ['Needs you', 'Today', 'Yesterday', 'Earlier'],
  )
  assert.deepEqual(
    rows.map((r) => r.visit.id),
    visits.map((v) => v.id).reverse(),
  )
  assert.equal(conversationRows(visits, now, ' TESTING ')[0].visit, visits[2])
  assert.equal(conversationRows(visits, now, 'trace slow').length, 4)
  assert.equal(conversationAge(now - 120000, now), '2m')
  assert.equal(conversationAge(yesterday, now), '8h')
  assert.equal(conversationAge(earlier, now), '1d')
})

test('only the current visit pulses while working or waiting for approval', () => {
  const [run] = sampleFactory(10000).runs
  const pulses = (stage) =>
    sessionTrace([{ ...run, stage }])
      .visits.map(visitActivity)
      .filter(Boolean)
  for (const stage of ['planning', 'preparing', 'coding', 'checking', 'verifying', 'approving'])
    assert.deepEqual(pulses(stage), ['working'])
  assert.deepEqual(pulses('review'), ['approval'])
  assert.deepEqual(pulses('specReview'), [])
  const { visits } = sessionTrace([{ ...run, created: 10000, stage: 'specReview' }])
  assert.equal(conversationRows(visits, 10000, '')[0].heading, 'Today')
  for (const stage of ['approved', 'cancelled', 'failed']) assert.deepEqual(pulses(stage), [])
})

test('spec approval forks the ring and keeps the same Testing chat through the join and repairs', () => {
  const [example] = sampleFactory(10000).runs
  const coding = { role: 'coding', attempt: 0, started: 9900, elapsedMs: null }
  const plan = { role: 'testing', attempt: 0, started: 9900, testPlan: true, elapsedMs: null }
  const run = { ...example, stage: 'coding', turns: [coding, plan], repairs: [] }
  const trace = () => sessionTrace([run])
  const first = trace()
  const [intake, code, test] = first.visits
  assert.deepEqual(
    conversationRows(first.visits, 10000, '')
      .filter((row) => row.heading === 'Running')
      .map((r) => r.visit.id),
    [test.id, code.id],
  )
  assert.equal(first.count, 1)
  assert.equal(code.current && test.current, true)
  assert.deepEqual(first.visits.map(visitActivity), [undefined, 'working', 'working'])
  assert.equal(test.status, 'Planning tests')
  assert.deepEqual(first.links, [
    { from: intake.id, to: code.id },
    { from: intake.id, to: test.id },
  ])
  coding.elapsedMs = 20
  assert.equal(trace().visits[1].status, 'Waiting for test plan')
  assert.equal(visitActivity(trace().visits[1]), undefined)
  coding.elapsedMs = null
  plan.elapsedMs = 20
  assert.equal(trace().visits[2].status, 'Waiting for implementation')
  assert.equal(visitActivity(trace().visits[2]), undefined)
  run.stage = 'cancelled'
  run.stoppedAt = 'coding'
  assert.equal(trace().visits.length, 3)
  assert.equal(trace().visits.filter((v) => v.current).length, 1)
  run.stage = 'checking'
  run.turns.push({ role: 'testing', attempt: 0, elapsedMs: null })
  const checks = trace()
  assert.equal(checks.visits[2].status, 'Running tests')
  assert.deepEqual(checks.visits.map(visitActivity), [undefined, undefined, 'working'])
  assert.deepEqual(checks.links.at(-1), { from: code.id, to: test.id })
  assert.equal(visitChatId(checks.visits[2]), visitChatId(test))
  run.repairs.push({ from: 'checking' })
  run.stage = 'coding'
  assert.deepEqual(
    trace()
      .visits.filter((v) => v.current)
      .map((v) => v.index),
    [1],
  )
  assert.equal(trace().visits.length, 4)
})

test('a Coding reply streams without moving the checked patch out of Review', () => {
  const [example] = sampleFactory(10000).runs
  const turn = { role: 'coding', attempt: 1, elapsedMs: null }
  const run = { ...example, stage: 'review', turns: [turn], repairs: [{}] }
  assert.equal(codingDiscussion(run), true)
  assert.equal(active(run), false)
  const { visits } = sessionTrace([run])
  const coding = visits.filter((v) => v.index === 1)
  assert.equal(visitActivity(coding[0]), undefined)
  assert.equal(visitActivity(coding[1]), 'working')
  assert.equal(visitActivity(visits.at(-1)), 'approval')
  turn.elapsedMs = 100
  assert.equal(codingDiscussion(run), false)
  assert.equal(visitActivity(coding[1]), undefined)
})

test('the paused Coding dot streams a follow-up until handoff without enabling approval', () => {
  const [example] = sampleFactory(10000).runs
  const turn = { role: 'coding', attempt: 1, discussion: true, elapsedMs: null }
  const run = {
    ...example,
    stage: 'failed',
    stoppedAt: 'coding',
    repairPaused: true,
    turns: [turn],
    repairs: [{ from: 'verifying' }],
  }
  const trace = () => sessionTrace([run]).visits
  assert.equal(codingDiscussion(run), true)
  assert.deepEqual(trace().map(visitActivity), [undefined, undefined, undefined, undefined, 'working'])
  turn.elapsedMs = 100
  assert.equal(codingDiscussion(run), false)
  assert.equal(trace().at(-1).id, run.id + ':4')
  assert.equal(trace().at(-1).current, true)
})

function reviewStop() {
  const [base] = sampleFactory(10000).runs
  return {
    ...base,
    tree: 'checked',
    stage: 'failed',
    stoppedAt: 'verifying',
    error: 'Review needs human input. See the agent report.',
    repairs: [{ from: 'verifying' }],
    reviewBlock: 3,
    turns: [
      { role: 'coding', attempt: 0, threadId: 'parent', elapsedMs: 1 },
      { role: 'review', attempt: 0, output: 'Earlier finding', elapsedMs: 2 },
      { role: 'coding', attempt: 1, threadId: 'child', output: 'Saved edit', elapsedMs: 3 },
      { role: 'review', attempt: 1, output: 'Which label?', elapsedMs: 4 },
    ],
  }
}

test('[recovery] Review links to the latest Coding visit and keeps both histories across reload', () => {
  const run = reviewStop()
  const coding = recoveryVisit(run)
  const review = sessionTrace([run]).visits.at(-1)
  assert.equal(coding.attempt, 1)
  assert.equal(coding.index, 1)
  assert.equal(review.status, 'Awaiting input')
  assert.equal(visitReply(review), 'Which label?')
  assert.equal(nextAction(run), 'Return to Coding')
  assert.equal(visitActivity(review), undefined)
  const turn = { role: 'coding', attempt: 1, threadId: 'child', discussion: true, elapsedMs: null }
  run.turns.push(turn)
  assert.equal(runStatus(run), 'Coding discussion')
  assert.equal(capacity({ runs: [run], runLimit: 1 }).full, true)
  assert.equal(visitActivity(coding), 'working')
  assert.equal(nextAction(run), undefined)
  assert.equal(recoveryVisit(run), undefined)
  turn.elapsedMs = 5
  turn.output = 'No changes yet.'
  const saved = JSON.parse(JSON.stringify(run))
  assert.equal(runStatus(saved), 'Awaiting input')
  assert.equal(capacity({ runs: [saved] }).live.length, 0)
  assert.equal(visitChatId(recoveryVisit(saved)), visitChatId(coding))
  assert.deepEqual(
    visitTurns(recoveryVisit(saved)).map((t) => t.output),
    ['Saved edit', 'No changes yet.'],
  )
  assert.equal(visitReply(sessionTrace([saved]).visits.at(-1)), 'Which label?')
  const editing = { ...saved, stage: 'coding', stoppedAt: undefined, error: '' }
  assert.equal(sessionTrace([editing]).visits.at(-1).id, review.id)
  assert.equal(visitReply(sessionTrace([editing]).visits.at(-1)), 'Which label?')
})

test('[recovery] failures without explicit, complete current Review evidence have no recovery action', () => {
  const run = reviewStop()
  for (const change of [
    { reviewBlock: undefined },
    { reviewBlock: 1 },
    { stage: 'cancelled' },
    { stage: 'discarded' },
    { stage: 'verifying' },
    { stoppedAt: 'checking' },
    { tree: '' },
    { patch: '' },
    { checks: '' },
    { turns: run.turns.map((t, i) => (i === 2 ? { ...t, threadId: undefined } : t)) },
    { turns: run.turns.map((t, i) => (i === 3 ? { ...t, elapsedMs: null } : t)) },
  ]) {
    const row = { ...run, ...change }
    assert.equal(reviewFeedback(row), undefined)
    assert.equal(recoveryVisit(row), undefined)
    assert.notEqual(nextAction(row), 'Return to Coding')
  }
})

test('Testing questions and reruns reuse the latest dot and keep the review history', () => {
  const [example] = sampleFactory(10000).runs
  const turn = { role: 'testing', attempt: 1, elapsedMs: null, discussion: true }
  const run = {
    ...example,
    stage: 'review',
    turns: [{ role: 'review', attempt: 1, elapsedMs: 40 }, turn],
    repairs: [{ from: 'checking' }],
  }
  const trace = () => sessionTrace([run]).visits
  const ids = trace().map(visitChatId)
  const tests = trace().filter((v) => v.index === 2)
  assert.equal(testingDiscussion(run), true)
  assert.equal(visitActivity(tests[0]), undefined)
  assert.equal(visitActivity(tests[1]), 'working')
  assert.equal(visitActivity(trace().at(-1)), 'approval')
  turn.discussion = false
  run.stage = 'checking'
  assert.equal(testingDiscussion(run), false)
  assert.deepEqual(trace().map(visitChatId), ids)
  assert.deepEqual(
    trace()
      .filter((v) => visitActivity(v))
      .map((v) => v.id),
    [tests[1].id],
  )
})

test('reopening Coding preserves Testing and Review dots through a subsequent repair', () => {
  const [example] = sampleFactory(10000).runs
  const turns = ['intake', 'coding', 'testing', 'testing', 'review'].map((role, index) => ({
    role,
    attempt: 0,
    testPlan: index === 2,
    elapsedMs: 10,
  }))
  const run = { ...example, stage: 'review', turns, repairs: [] }
  const trace = () => sessionTrace([run]).visits
  const prior = trace().map(visitChatId)
  run.stage = 'coding'
  turns.push({ role: 'coding', attempt: 0, elapsedMs: null })
  assert.deepEqual(trace().map(visitChatId), prior)
  assert.deepEqual(
    trace()
      .filter((v) => v.current)
      .map((v) => v.index),
    [1],
  )
  run.repairs.push({ from: 'checking' })
  assert.deepEqual(trace().slice(0, 4).map(visitChatId), prior)
  assert.equal(trace().at(-1).attempt, 1)
  assert.equal(trace().at(-1).stage.name, 'Coding')
})

test('Knowledge shows real evidence links, repair attempts and only the selected example', async () => {
  const { sourceDetails, turnLabel, briefingForVisit } = await import('../src/domains/factory/knowledge.ts')
  const { sampleBriefings } = await import('../src/domains/factory/example.ts')
  const [run, other] = sampleFactory(0).runs
  assert.equal(sampleBriefings(other).length, 0)
  const history = [{ turns: [0] }, { turns: [1, 2] }, { turns: [3] }]
  const visit = {
    run: {
      turns: [
        { role: 'intake', attempt: 0 },
        { role: 'testing', attempt: 0 },
        { role: 'testing', attempt: 1 },
        { role: 'delivery', attempt: 1 },
      ],
    },
    stage: { name: 'Testing' },
    attempt: 1,
  }
  assert.equal(briefingForVisit(history, visit), history[1])
  assert.equal(briefingForVisit(history, { ...visit, stage: { name: 'Intake' }, attempt: 0 }), history[0])
  assert.equal(sampleBriefings(run)[0].sources.filter((s) => s.uses.length).length, 2)
  assert.equal(
    sourceDetails({ claim: 'one & two', from: 'A', relation: 'needs', to: 'B' }).href,
    '#/knowledge?node=evidence%3Aone%20%26%20two',
  )
  assert.match(
    sourceDetails({ id: 'svc', kind: 'service', title: 'API', dependencies: ['Search'] }).detail,
    /Depends on Search/,
  )
  assert.equal(sourceDetails(sampleBriefings(run)[0].sources[1].source).href, '#/factory?run=example-471')
  assert.equal(turnLabel({ turns: [{ role: 'testing', attempt: 2 }] }, 0), 'Testing · Repair 2')
  assert.equal(turnLabel({ turns: [{ role: 'testing', testPlan: true, attempt: 0 }] }, 0), 'Test plan')
})

test('two run streams survive interleaved writes, stale refreshes and either completion order', () => {
  const board = sampleFactory(10000)
  const [alpha, beta] = board.runs.map((run) => ({ ...run, stage: 'coding', events: [] }))
  const original = { ...board, version: 4, runs: [beta, alpha] }
  const first = { ...alpha, events: ['alpha'], stage: 'checking' }
  const second = { ...beta, events: ['beta'] }
  const a = mergeEvent(original, alpha.id, first)
  assert.equal(mergeEvent(a, alpha.id, second), a)
  const both = mergeEvent(a, beta.id, second)
  const refreshed = mergeBoard(both, { ...original, version: 5, runs: [alpha, beta] }, original)
  assert.deepEqual(refreshed.runs, [first, second])
  assert.equal(mergeBoard(refreshed, original, refreshed), refreshed)
  for (const [done, pending] of [
    [first, second],
    [second, first],
  ]) {
    const finished = { ...done, stage: 'cancelled' }
    const progress = { ...pending, events: ['still running'] }
    const latest = mergeEvent(refreshed, pending.id, progress)
    const next = mergeBoard(latest, { ...board, version: 6, runs: [finished, pending] }, refreshed)
    assert.deepEqual(next.runs, [finished, progress])
    assert.equal(mergeEvent(next, done.id, done), next)
    assert.deepEqual(capacity(next).live, [progress])
  }
})

test('one run with parallel agents shares one slot; checked and paused discussions each occupy one', () => {
  const [base] = sampleFactory(10000).runs
  const coding = {
    ...base,
    stage: 'coding',
    turns: [
      { role: 'coding', elapsedMs: null },
      { role: 'testing', testPlan: true, elapsedMs: null },
    ],
  }
  assert.equal(runStatus(coding), 'Coding and test planning')
  const review = { ...base, id: 'review', task: 'review' }
  const board = { runLimit: 2, runs: [coding, review], queue: [] }
  assert.deepEqual(capacity(board).live, [coding])
  for (const role of ['coding', 'testing']) {
    for (const stage of ['review', 'failed']) {
      const turn = { role, discussion: true, elapsedMs: null }
      const chat = { ...review, stage, repairPaused: true, turns: [turn] }
      const current = { ...board, runs: [coding, chat] }
      const slots = capacity(current)
      assert.equal(slots.full, true)
      assert.match(slots.blocked('third'), /free run slot/)
      assert.equal(slots.duplicate('third'), undefined)
      assert.match(slots.blocked(chat.task), /already running/)
      assert.match(runStatus(chat), /discussion/)
      turn.elapsedMs = 10
      assert.equal(capacity(current).blocked(chat.task), undefined)
    }
  }
})

test('ten jobs keep HTTP connections free, stream the selection and poll the rest', () => {
  const board = sampleFactory(10000)
  assert.equal(board.runLimit, 4)
  board.runLimit = 10
  board.runs = Array.from({ length: 10 }, (_, i) => ({
    ...board.runs[0],
    id: 'run' + i,
    task: 'task' + i,
    stage: 'coding',
  }))
  board.queue = [{ id: 'waiting', task: 'next', title: 'Update dashboard' }]
  const { live, full } = capacity(board)
  assert.equal(full, true)
  assert.equal(live.length, 10)
  for (const selected of live) {
    const { ids, refreshMs } = liveUpdates(live, selected.id)
    assert.equal(ids.split(',').length, 2)
    assert.ok(ids.split(',').includes(selected.id))
    assert.equal(refreshMs, 2000)
  }
  assert.equal(liveUpdates(live, 'waiting').ids, 'run0,run1')
  assert.equal(liveUpdates(live.slice(-2)).refreshMs, 15000)
  const incoming = { ...board, version: 1, runLimit: 1, queue: [] }
  incoming.runs = live.map((r) => (r.id === 'run7' ? { ...r, stage: 'checking' } : r))
  const next = mergeBoard(board, incoming, board)
  assert.equal(next.runs[7].stage, 'checking')
  assert.deepEqual(next.queue, [])
  assert.equal(capacity(next).full, true)
  assert.equal(capacity(next).live.length, 10)
})

import { factoryEffort, intakeDefaults } from '../src/domains/factory/effort.ts'

test('[FR-001] Factory offers Auto without mutating ordinary reasoning levels', () => {
  const levels = ['low', 'medium']
  assert.deepEqual(factoryEffort(levels), ['auto', 'low', 'medium'])
  assert.deepEqual(levels, ['low', 'medium'])
  assert.deepEqual(factoryEffort([]), ['auto'])
  assert.deepEqual(intakeDefaults(), { model: '', effort: 'auto' })
  assert.deepEqual(intakeDefaults({ model: 'astra' }), { model: 'astra', effort: 'auto' })
  assert.equal(intakeDefaults({ model: 'astra', effort: '' }).effort, '')
  assert.equal(intakeDefaults({ model: 'astra', effort: 'low' }).effort, 'low')
})

import { usageSummary } from '../src/domains/factory/usage.ts'

test('[FR-006] parallel planning, repeated Coding and replay after reload count distinct invocations', () => {
  const first = { role: 'coding', thread: 'c', turn: '1', tokens: 100, total: 100, visit: 0 }
  const run = {
    turns: [{ role: 'coding' }, { role: 'testing', testPlan: true }],
    usage: [
      first,
      { ...first, turn: '2', total: 140, tokens: 40 },
      { role: 'testing', thread: 't', turn: '1', tokens: 20, visit: 1 },
      first,
    ],
  }
  const totals = usageSummary(JSON.parse(JSON.stringify(run)))
  assert.equal(totals.coding, '140')
  assert.equal(totals.testing, '20')
  assert.equal(totals.run, '160')
  run.usage.push({ ...first, thread: 'repair', tokens: 7 }, { ...first, turn: 'retry', tokens: 3 })
  assert.equal(usageSummary(run).run, '170')
})

test('[FR-007] legacy snapshots, missing follow-ups, conflicts and verified zero remain distinct', () => {
  const turns = [{ role: 'intake', threadTokens: 999 }]
  const zero = { role: 'intake', thread: 'a', turn: 'one', tokens: 0, visit: 0 }
  assert.equal(usageSummary({ turns }).run, 'Unavailable')
  assert.equal(usageSummary({ turns, usage: [zero] }).run, '0')
  const discussion = { role: 'coding', thread: 'b', turn: 'two' }
  assert.equal(usageSummary({ turns, usage: [{ ...zero, tokens: 6, complete: false }] }).run, '6 partial')
  const mixed = usageSummary({ turns, usage: [zero, discussion] })
  assert.equal(mixed.coding, 'Unavailable')
  assert.equal(mixed.intake, '0')
  assert.equal(mixed.run, '0 partial')
  assert.equal(usageSummary({ turns, usage: [zero, { ...zero, tokens: 1 }] }).run, 'Unavailable')
  assert.equal(usageSummary({ turns, usage: [{ ...discussion, tokens: 8 }] }).run, '8 partial')
})

test('[FR-005] history shows effective effort per role across native steps and discussions', () => {
  const first = { role: 'intake', thread: 'i', turn: 'draft', tokens: 6, effort: 'medium', visit: 0 }
  const totals = usageSummary({
    turns: [{ role: 'intake' }],
    usage: [
      first,
      { ...first, turn: 'tasks', tokens: 4 },
      { ...first, turn: 'question', visit: null, tokens: 5, effort: 'high' },
      { role: 'review', thread: 'r', turn: 'report', tokens: 9, effort: 'high' },
      { role: 'delivery', thread: 'd', turn: 'notes', tokens: null },
    ],
  })
  assert.equal(totals.intake, '15')
  assert.equal(totals.efforts.intake, 'Mixed')
  assert.equal(totals.efforts.review, 'High')
  assert.equal(totals.efforts.delivery, 'Effort unavailable')
  assert.equal(totals.run, '24 partial')
})

import { preferenceScope } from '../src/domains/factory/effort.ts'
import { discussionStream } from '../src/domains/factory/discussion.ts'

test('[FR-001] opening Intake keeps the saved composer model and model-specific effort keys', () => {
  const initial = preferenceScope()
  assert.equal(initial, 'intake')
  assert.equal(preferenceScope({ index: 0, id: 'run-0' }), initial)
  assert.equal(preferenceScope({ index: 1, id: 'run-1' }), 'run-1')
})

test('[FR-005] direct discussion completion and interruption await the board refresh', async () => {
  for (const interrupted of [false, true]) {
    const events = []
    async function* answer() {
      yield 'reply'
      if (interrupted) throw Error('interrupted')
    }
    const stream = discussionStream(answer(), async () => {
      await Promise.resolve()
      events.push('refreshed')
    })
    assert.equal((await stream.next()).value, 'reply')
    assert.deepEqual(events, [])
    if (interrupted) await assert.rejects(stream.next(), /interrupted/)
    else assert.equal((await stream.next()).done, true)
    assert.deepEqual(events, ['refreshed'])
  }
})

test('Automated visits cost zero, legacy gaps stay unknown and explicit questions still count', () => {
  const turns = [{ role: 'testing', automated: true }, { role: 'delivery', automated: true }]
  const local = usageSummary({ turns })
  assert.equal(local.run, '0')
  assert.equal(local.testing, '0')
  assert.equal(local.efforts.testing, 'Automated')
  assert.equal(local.efforts.delivery, 'Automated')
  const usage = [{ role: 'testing', thread: 'discussion', turn: 'one', tokens: 123, effort: 'low' }]
  const asked = usageSummary({ turns, usage })
  assert.equal(asked.run, '123')
  assert.equal(asked.efforts.testing, 'Low')
  assert.equal(usageSummary({ turns: [...turns, { role: 'coding' }], usage }).run, '123 partial')
})
