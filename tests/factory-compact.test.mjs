import { codingDiff, diffChunks } from '../src/domains/factory/codingDiff.ts'
import {
  runSteps,
  codingProgress,
  deliveryStatus,
  intakeStatus,
} from '../src/domains/factory/progressModel.ts'
import { taskTurns, taskVisit, replyTarget } from '../src/domains/factory/taskConversation.ts'
import { taskRows } from '../src/domains/factory/conversations.ts'
import { reviewChat } from '../src/domains/factory/reviewChat.ts'
import { testingChat } from '../src/domains/factory/testingChat.ts'
import { codingChanges, codingChat, codingFailure } from '../src/domains/factory/codingChat.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { sampleFactory } from '../src/domains/factory/example.ts'
import { runStatus, sessionTrace } from '../src/domains/factory/model.ts'
import {
  codingFiles,
  documentsFor,
  intakeText,
  reviewDetails,
  reviewCommentary,
  visitState,
} from '../src/domains/factory/compact.ts'
import {
  testingEvidence,
  verificationReady,
  verificationSummary,
  recordingLabel,
  recordingNote,
  recoveredRecordings,
  failureClue,
} from '../src/domains/factory/checkSummary.ts'
import { toolSummary } from '../src/design-system/replies/toolSummary.ts'
import { compactTesting, testingTools } from '../src/domains/factory/compactTesting.ts'
import { deliveryEvidence } from '../src/domains/factory/compactDelivery.ts'

const [review, delivered] = sampleFactory(10000).runs
const visits = (changes) => sessionTrace([{ ...review, ...changes }]).visits
const turn = (role, output, changes) => ({
  role,
  output,
  attempt: 0,
  elapsedMs: 10,
  activity: [],
  ...changes,
})

test('Intake and Coding use saved spec checkboxes, not inferred completion or chat replies', () => {
  const [intake, coding] = visits()
  const docs = review.specKit.revisions[0].documents
  assert.equal(intakeText(intake), docs.spec)
  assert.equal(documentsFor(coding).tasks, docs.tasks)
  assert.match(documentsFor(coding).tasks, /\[ \] T002/)
  const direct = visits({
    specKit: undefined,
    turns: [turn('intake', 'Actual brief'), turn('intake', 'Follow-up', { discussion: true })],
  })
  assert.equal(intakeText(direct[0]), 'Actual brief')
  assert.equal(documentsFor(direct[1]), undefined)
  assert.equal(intakeText(visits(delivered)[0]), delivered.title)
})

test('direct Intake shows the saved ticket until it has a successful brief', () => {
  const directDescription = 'Measure slow search requests.'
  const intake = (stage, output, changes) =>
    visits({
      specKit: undefined,
      directDescription,
      stage,
      turns: [turn('intake', output, { elapsedMs: stage === 'preparing' ? null : 10 })],
      ...changes,
    })[0]
  const failed = intake('failed', 'Checkout failed', { stoppedAt: 'preparing', error: 'Checkout failed' })
  assert.equal(intakeText(failed), directDescription)
  assert.equal(documentsFor(failed), undefined)
  assert.equal(intakeText(intake('cancelled', 'Cancelled', { stoppedAt: 'preparing' })), directDescription)
  assert.equal(intakeText(intake('preparing', 'Partial draft')), directDescription)
  assert.equal(intakeText(intake('preparing', '', { directDescription: '' })), review.title)
  assert.equal(intakeText(intake('coding', 'Saved brief')), 'Saved brief')
  assert.equal(intakeText(intake('failed', 'Saved brief', { stoppedAt: 'coding' })), 'Saved brief')
})

test('Coding hides the retained baseline until a repair has its own accepted tree', () => {
  const repairs = [{ from: 'checking', tree: 'previous', feedback: 'Fix the boundary' }]
  const coding = (changes) =>
    visits({ repairs, stage: 'coding', tree: 'previous', ...changes }).find(
      (v) => v.index === 1 && v.attempt === 1,
    )
  assert.deepEqual(codingFiles(coding()), [])
  assert.deepEqual(codingFiles(coding({ stage: 'failed', stoppedAt: 'coding', repairPaused: true })), [])
  assert.deepEqual(codingFiles(coding({ tree: undefined, repairPaused: true })), [])
  const patch = review.patch.replaceAll('src/search.ts', 'src/replacement.ts')
  const accepted = coding({ stage: 'checking', tree: 'replacement', patch })
  assert.deepEqual(
    codingFiles(accepted).map((file) => file.path),
    ['src/replacement.ts'],
  )
  for (const stoppedAt of ['checking', 'verifying']) {
    const paused = { stage: 'failed', stoppedAt, repairPaused: true }
    assert.deepEqual(codingFiles(coding(paused)), [])
    const replacement = coding({ ...paused, tree: 'replacement', patch })
    assert.equal(codingFiles(replacement)[0]?.diff, patch)
  }
})

test('Coding keeps hunks together per file, counting content rather than headers', () => {
  const deletion = [
    'diff --git a/old file b/old file',
    '--- a/old file',
    '+++ /dev/null',
    '@@ -1 +0,0 @@',
    '--- actual content',
  ].join('\n')
  const files = codingFiles(visits({ patch: review.patch + deletion })[1])
  assert.deepEqual(
    files.map(({ path, added, removed }) => [path, added, removed]),
    [
      ['src/search.ts', 5, 1],
      ['old file', 0, 1],
    ],
  )
  assert.equal(files[1].diff, deletion)
  assert.equal(files[0].diff, review.patch)
})

test('earlier visits use only their own repair, report, check and recording', () => {
  const recording = {
    name: 'run_playwright',
    status: 'completed',
    result: JSON.stringify({ passed: true, recording: 'local', completed: 2, total: 2 }),
  }
  const activity = [
    { tool: { id: 'span-node_test', status: 'completed', result: '# pass 2\n# fail 1\nnot ok 3 - slow' } },
    { tool: recording },
  ]
  const trace = visits({
    repairs: [
      { from: 'checking', feedback: 'Boundary failed' },
      { from: 'verifying', feedback: 'Fix the condition' },
    ],
    turns: [
      turn('testing', 'Reported pass', { activity }),
      turn('review', 'src/old.ts:9', { attempt: 1 }),
      turn('review', 'New finding', { attempt: 2 }),
    ],
  })
  assert.deepEqual(codingFiles(trace[1]), [])
  assert.equal(visitState(trace[1]), 'Earlier attempt')
  const earlier = compactTesting(trace[2])
  assert.equal(earlier.evidence.summary.label, '2 passed · 1 failed')
  assert.equal(earlier.evidence.summary.failed, true)
  assert.equal(earlier.feedback, 'Boundary failed')
  assert.deepEqual(earlier.failures, ['not ok 3 - slow'])
  assert.deepEqual(
    earlier.evidence.videos.map((v) => v.index),
    [1],
  )
  assert.equal(compactTesting(trace[4]).evidence, undefined)
  assert.deepEqual(reviewDetails(trace[5]), {
    decision: 'Returned to Coding',
    blocker: 'Fix the condition',
    findings: 'src/old.ts:9',
    action: undefined,
  })
  assert.equal(codingFiles(trace[6]).length, 1)
  assert.equal(compactTesting(trace[7]).evidence.summary.label, '12 passed · 0 failed')
  assert.equal(reviewDetails(trace[8]).findings, 'New finding')
})

test('a plan, missing output or discussion is not a result; interrupted patch checks are not tests', () => {
  const plan = turn('testing', 'Expect 99 passes', { testPlan: true })
  const planned = visits({ stage: 'coding', turns: [plan] })[2]
  assert.equal(compactTesting(planned).plan, plan.output)
  assert.equal(compactTesting(planned).evidence, undefined)
  assert.equal(visitState(planned), 'Waiting for implementation')
  assert.equal(compactTesting(visits({ checks: '' })[2]).evidence, undefined)
  const tool = { id: 'span-git_diff_check', status: 'interrupted' }
  const result = compactTesting(
    visits({
      turns: [
        plan,
        turn('testing', '', { activity: [{ tool }] }),
        turn('testing', 'Passed', { discussion: true }),
      ],
    })[2],
  )
  assert.equal(result.patchOnly, true)
  assert.equal(result.evidence.summary.label, 'Patch check interrupted')
  assert.equal(result.evidence.summary.failed, true)
  const patch = compactTesting(visits({ check: 'patch', checks: 'Git patch check passed.' })[2])
  assert.equal(patch.evidence.summary.label, 'Patch check passed')
})

test('Testing distinguishes interrupted npm and Node assertion failures from execution stops', () => {
  const result = (check, log, error = '') => {
    const tool = { id: 'span-' + check + '_test', status: 'interrupted', result: log }
    const visit = visits({
      stage: 'failed',
      stoppedAt: 'checking',
      error,
      check,
      turns: [turn('testing', '', { activity: [{ tool }] })],
    })[2]
    return compactTesting(visit).evidence
  }
  const npm = result('npm', 'FAIL src/search.test.ts\nTests: 1 failed, 2 passed')
  assert.equal(npm.summary.label, '2 passed · 1 failed')
  assert.equal(npm.summary.failed, true)
  assert.equal(npm.interrupted, false)
  assert.equal(result('node', '# pass 4\n# fail 1').summary.label, '4 passed · 1 failed')
  assert.equal(result('npm', 'Tests timed out.').summary.label, 'Tests interrupted')
  const timedOut = result('npm', 'Tests timed out.\nTests: 1 failed, 2 passed', 'Tests timed out.')
  assert.equal(timedOut.summary.label, 'Tests interrupted · 2 passed · 1 failed')
  assert.equal(result('node', 'Cannot find module').interrupted, true)
})

test('Cancelling Testing after a check finishes does not interrupt the recorded result', () => {
  const cancelled = (tool) => {
    const visit = visits({
      stage: 'cancelled',
      stoppedAt: 'checking',
      turns: [turn('testing', '', { activity: tool ? [{ tool }] : [] })],
    })[2]
    assert.equal(visitState(visit), 'Cancelled')
    return compactTesting(visit).evidence
  }
  const node = { id: 'span-node_test', status: 'completed', result: '# pass 4\n# fail 0' }
  const completed = cancelled(node)
  assert.equal(completed.interrupted, false)
  assert.deepEqual(completed.summary, { label: '4 passed · 0 failed', failed: false })
  const patch = { id: 'span-git_diff_check', status: 'completed', result: 'Git patch check passed.' }
  assert.deepEqual(cancelled(patch).summary, { label: 'Patch check passed', failed: false })
  assert.equal(cancelled().summary.label, '12 passed · 0 failed')
  const failed = cancelled({ ...node, status: 'interrupted', result: '# pass 3\n# fail 1' })
  assert.deepEqual(failed.summary, { label: '3 passed · 1 failed', failed: true })
  for (const status of ['running', 'interrupted']) {
    const stopped = cancelled({ id: node.id, status, result: '' })
    assert.equal(stopped.interrupted, true)
    assert.deepEqual(stopped.summary, { label: 'Tests interrupted', failed: true })
  }
})

test('Testing reads npm runner totals without counting assertion descriptions', () => {
  const npm = (result, status = 'interrupted') => {
    const tool = { id: 'span-npm_test', status, result }
    const visit = visits({ check: 'npm', turns: [turn('testing', '', { activity: [{ tool }] })] })[2]
    return compactTesting(visit).evidence.summary
  }
  for (const log of [
    '  3 passing (12ms)\n  2 failing',
    'Tests: 2 failing, 3 passing',
    '3 passing, 2 failing',
    '3 passed\n2 failed',
  ])
    assert.deepEqual(npm(log), { label: '3 passed · 2 failed', failed: true })
  assert.equal(npm('2 failing').label, '2 tests failed')
  assert.equal(npm('  1 passing (1s)', 'completed').label, '1 test passed')
  const assertions = 'not ok 1 - 99 passing\nAssertionError: 2 failing\n1 failing case\nTests 3 failing paths'
  assert.equal(npm(assertions).label, 'Tests interrupted')
})

test('Review uses the current decision and existing action, never an approval for blocked work', () => {
  assert.equal(reviewDetails(visits()[3]).action, 'Review patch')
  const failed = visits({
    stage: 'failed',
    stoppedAt: 'verifying',
    error: 'Blocked: missing input',
    specKit: undefined,
  })[3]
  assert.equal(reviewDetails(failed).blocker, failed.run.error)
  assert.equal(reviewDetails(failed).findings, '')
  assert.notEqual(reviewDetails(failed).action, 'Review patch')
  assert.equal(reviewDetails(visits(delivered)[3]).action, undefined)
})

test('Delivery rejects a fork sharing the commit after checkout reassignment', () => {
  const commit = 'd'.repeat(40)
  const visit = visits({ ...delivered, commit, github: 'original/search' })[4]
  const fork = { repo: 'fork/search', head: commit, number: 42 }
  const original = { ...fork, repo: 'original/search' }
  const local = deliveryEvidence(visit, [], [fork], fork.repo)
  assert.equal(local.commit, commit)
  assert.equal(local.pull, undefined)
  assert.equal(deliveryEvidence(visit, [], [original, fork]).pull, original)
  const conflict = { github: fork.repo, sessions: [{ ...delivered, commit }] }
  assert.equal(deliveryEvidence(visit, [conflict], [original], original.repo).pull, undefined)
})

test('Delivery keeps the offline commit and requires an exact, unique repository and PR match', () => {
  const commit = 'a'.repeat(40)
  const visit = visits({ ...delivered, commit })[4]
  const pull = { repo: 'team/search', head: commit, number: 482, title: delivered.title }
  const match = (pulls, origin = 'Team/Search') => deliveryEvidence(visit, [], pulls, origin)
  assert.equal(deliveryEvidence(visit).commit, commit)
  assert.equal(match([pull]).pull, pull)
  assert.equal(match([pull], 'other/search').pull, undefined)
  assert.equal(match([pull, { ...pull, number: 483 }]).pull, undefined)
  assert.equal(match([{ ...pull, head: commit.slice(0, 8) }]).pull, undefined)
  assert.equal(deliveryEvidence(visits({ ...delivered, base: commit, commit })[4]), undefined)
  const legacy = visits(delivered)[4]
  assert.equal(deliveryEvidence(legacy, [], [pull], pull.repo), undefined)
  const lesson = { session: delivered.id, ticket: delivered.task, commit }
  const repo = { github: pull.repo, sessions: [], lessons: [lesson] }
  assert.equal(deliveryEvidence(legacy, [repo], [pull]).pull, pull)
  const other = { ...repo, github: 'other/search' }
  assert.equal(deliveryEvidence(legacy, [repo, other], [pull]), undefined)
  assert.equal(deliveryEvidence(visit, [repo, other], [pull]).pull, undefined)
  const indexed = { ...repo, lessons: [], sessions: [{ ...delivered, commit }] }
  assert.equal(deliveryEvidence(legacy, [indexed], [pull]).pull, pull)
  assert.equal(deliveryEvidence(legacy, [{ ...repo, lessons: [{ ...lesson, session: 'other' }] }]), undefined)
})

test('Autonomous Testing and Review use the selected attempt, never the final log or model claims', () => {
  const plan = [{ id: 'node', applicable: true, required: true, reason: 'Node tests' }]
  const tested = (attempt, generation, status) => {
    const tree = 'tree' + attempt
    return turn('testing', 'All passed', {
      attempt,
      passedGeneration: generation,
      evidence: {
        tree,
        generation,
        plan,
        results: [{ id: 'node', tree, generation, status, elapsedMs: 4, detail: 'Observed', retries: 0 }],
      },
    })
  }
  const failed = tested(0, 1, 'failed')
  const first = tested(1, 2, 'passed')
  const latest = tested(1, 3, 'passed')
  const report = turn('review', 'Ready', { attempt: 1, passedGeneration: 3 })
  const run = {
    check: 'auto',
    checks: 'Model says all tests passed',
    base: 'base',
    tree: 'tree1',
    verification: { base: 'base', plan, generation: 3 },
    repairs: [{ tree: 'tree0', from: 'checking', feedback: 'Fix' }],
    turns: [failed, first, latest, report],
  }
  const [earlier, current] = visits(run)
    .filter((v) => v.index === 2)
    .map(compactTesting)
  assert.equal(earlier.evidence.summary.failed, true)
  assert.equal(earlier.evidence.summary.label, '0/1 required checks passed')
  assert.equal(current.turn, latest)
  assert.equal(current.evidence.summary.label, '1/1 required checks passed')
  assert.equal(testingEvidence(run), undefined)
  assert.equal(verificationReady(run), true)
  assert.equal(verificationReady({ ...run, turns: [failed, first, report] }), false)
  assert.equal(verificationReady({ ...run, tree: 'replaced' }), false)
  latest.evidence.results[0].status = 'skipped'
  assert.equal(verificationReady(run), false)
  latest.evidence.results = []
  assert.equal(testingEvidence(run, latest).summary.failed, true)
})

test('Coding distinguishes live guidance, corrections, questions, and a disconnected transcript', () => {
  const code = turn('coding', 'Edited the index.', { threadId: 'thread' })
  const state = (stage, changes = {}) => codingChat(visits({ stage, turns: [code], ...changes })[1])
  assert.equal(state('review').mode, 'edit')
  assert.equal(state('review').detail, '1 file · 12 tests passed')
  assert.equal(state('review', { turns: [] }).mode, 'transcript')
  assert.equal(state('checking').mode, 'ask')
  assert.equal(state('failed', { stoppedAt: 'coding', patch: '' }).mode, 'ask')
  assert.equal(state('failed', { stoppedAt: 'coding', repairPaused: true }).mode, 'edit')
  assert.equal(state('failed', { stoppedAt: 'coding', repairPaused: true, patch: '' }).mode, 'ask')
  const live = { ...code, elapsedMs: null }
  assert.equal(state('coding', { turns: [live] }).mode, 'connecting')
  assert.equal(state('coding', { turns: [{ ...live, canSteer: true }] }).mode, 'guide')
  const discussion = state('review', { turns: [code, { ...live, discussion: true }] })
  assert.equal(discussion.mode, 'answering')
  assert.equal(discussion.ready, false)
  assert.equal(
    state('coding', { events: ['Coding completed 1 of 2 tasks · Testing will verify T002'] }).detail,
    '2 tasks',
  )
})

test('Coding keeps file summaries on accepted edits, including after a question and an unchanged handoff', () => {
  const first = turn('coding', 'First')
  const question = turn('coding', 'Explained', { discussion: true })
  const unchanged = turn('coding', 'Already done')
  const summary = { count: 1, paths: ['src/search.ts'] }
  const changes = (...turns) => codingChanges(visits({ turns })[1])
  assert.deepEqual(changes(first, question), [summary, undefined])
  assert.deepEqual(changes(first, unchanged), [undefined, undefined])
  assert.deepEqual(changes({ ...first, changedFiles: summary }, question, unchanged), [
    summary,
    undefined,
    undefined,
  ])
})

test('The Coding error only attributes a blocked check to the corresponding saved worker report', () => {
  const failure = (output) =>
    visits({
      stage: 'failed',
      stoppedAt: 'coding',
      error: 'Spec Kit did not complete the approved tasks.md checklist.',
      patch: '',
      turns: [turn('coding', output, { threadId: 'thread' })],
    })[1]
  const blocked = failure('T002 remains unchecked because local Node execution was denied.')
  assert.equal(codingChat(blocked).status, 'Verification blocked')
  assert.match(codingFailure(blocked), /T002.*No patch was saved/)
  assert.equal(
    codingFailure(failure('Incomplete.')),
    'The approved checklist is incomplete. No patch was saved.',
  )
})

test('Testing keeps a plan separate from execution, including when Coding stops', () => {
  const plan = turn('testing', 'Plan only.', { threadId: 'planner', testPlan: true })
  const state = (stage, changes) => testingChat(visits({ stage, patch: '', turns: [plan], ...changes })[2])
  const waiting = state('coding')
  assert.equal(waiting.status, 'Plan ready · No tests run')
  assert.equal(waiting.evidence, undefined)
  assert.equal(waiting.canStop, true)
  assert.equal(waiting.openCoding, true)
  const blocked = state('failed', { stoppedAt: 'coding' })
  assert.match(blocked.detail, /before a patch/)
  assert.equal(blocked.canStop, false)
  assert.equal(blocked.mode, 'ask')
  assert.equal(blocked.ready, false)
  assert.equal(state('checking').status, 'Starting automated tests')
  assert.equal(state('checking').detail, '')
  assert.equal(state('checking', { check: 'patch' }).status, 'Starting the patch check')
  assert.equal(state('checking').mode, 'connecting')
  assert.equal(state('checking').placeholder, 'Guide this check…')
})

test('Only the latest eligible Testing visit offers reruns. Questions never replace its evidence.', () => {
  const check = turn('testing', 'Report', {
    threadId: 'tester',
    activity: [
      {
        tool: {
          id: 'span-node_test',
          status: 'interrupted',
          result: 'not ok 1\nExpected no query field.\n# fail 1',
        },
      },
    ],
  })
  const question = turn('testing', 'Explanation', { threadId: 'tester', discussion: true })
  const failure = {
    stage: 'failed',
    tree: 'saved',
    stoppedAt: 'checking',
    turns: [check, question],
    error: 'The selected check failed.',
  }
  const state = (changes) => testingChat(visits({ ...failure, ...changes })[2])
  assert.equal(state().mode, 'rerun')
  assert.equal(state().status, 'Check failed')
  assert.equal(state().detail, 'Expected no query field.')
  assert.equal(state().turn, check)
  assert.equal(state({ patch: '' }).mode, 'ask')
  assert.equal(state({ tree: '' }).mode, 'ask')
  assert.equal(state({ reviewBlock: 0 }).mode, 'ask')
  assert.equal(state({ turns: [] }).mode, 'transcript')
  const earlier = state({ stage: 'review', repairs: [{ from: 'checking', feedback: 'Fix' }] })
  assert.equal(earlier.status, 'Earlier attempt')
  assert.equal(earlier.mode, 'ask')
  assert.equal(earlier.ready, false)
  const live = {
    ...check,
    elapsedMs: null,
    activity: [{ tool: { id: 'span-node_test', status: 'running' } }],
  }
  const active = state({ stage: 'checking', turns: [live] })
  assert.equal(active.canStop, true)
  assert.equal(active.detail, '')
  assert.equal(active.status, 'Running automated tests')
  assert.equal(active.evidence.running, true)
  assert.equal(active.sendMode, state({ stage: 'checking', turns: [{ ...live, canSteer: true }] }).sendMode)
  assert.notEqual(active.sendMode, state().sendMode)
  assert.equal(state({ stage: 'review', turns: [check, { ...question, elapsedMs: null }] }).ready, false)
  assert.equal(state({ stage: 'review', check: 'patch', turns: [] }).ready, true)
})

test('Recording notes distinguish a UI exemption from a missing or pending video', () => {
  const plan = turn('testing', '**UI recording:** Not applicable. CLI only.', { testPlan: true })
  const run = { ...review, turns: [plan] }
  const check = turn('testing', '', { elapsedMs: null })
  assert.equal(recordingNote(run, check), 'Screen recording not required by the test plan')
  assert.equal(recordingNote(run, { ...check, attempt: 1 }), undefined)
  assert.equal(recordingNote(run, { ...check, attempt: 1, elapsedMs: 50 }), 'No screen recording saved')
  check.activity = [{ tool: { name: 'run_playwright', status: 'running' } }]
  assert.equal(recordingNote(run, check), undefined)
  assert.equal(recordingNote(run, { ...check, elapsedMs: 30 }), 'Screen recording unavailable')
})

test('Section dividers follow actual work, skipping the parallel planner and follow-ups', () => {
  const turns = [
    turn('coding', 'start'),
    turn('testing', 'plan', { testPlan: true }),
    turn('coding', 'more'),
    turn('testing', 'check'),
    turn('testing', 'rerun'),
    turn('review', 'review'),
    turn('coding', 'answer', { discussion: true }),
    turn('delivery', 'draft'),
  ].map((t, started) => ({ ...t, started }))
  assert.deepEqual(
    taskTurns(visits({ turns, stage: 'approved' })).map((t) => t.section),
    ['Coding · Tasks approved', undefined, undefined, 'Testing', undefined, 'Review', undefined, 'Delivery'],
  )
})

test('Testing separates browser coverage gaps and recording retries from required checks', () => {
  const plan = ['git', 'node', 'browser'].map((id) => ({ id, required: id !== 'browser', applicable: true }))
  const data = {
    plan,
    generation: 1,
    tree: 'tree',
    results: plan.map(({ id, required }) => ({
      id,
      generation: 1,
      tree: 'tree',
      status: required ? 'passed' : 'skipped',
    })),
  }
  assert.equal(verificationSummary(data), '2 required checks passed · Browser check skipped')
  data.results[1].generation++
  assert.match(verificationSummary(data), /^1\/2 required checks passed/)
  const recordings = [
    { viewport: 'Desktop', passed: false, failure: 'invalid_assertion' },
    { viewport: 'Mobile', passed: true, completed: 1 },
    { viewport: 'Desktop', passed: true, completed: 19 },
  ]
  assert.deepEqual(recordingLabel(recordings, 0), { attempt: 'First attempt', outcome: 'Assertion error' })
  assert.deepEqual(recordingLabel(recordings, 1), { attempt: 'Recording', outcome: '1 step passed' })
  assert.deepEqual(recordingLabel(recordings, 2), { attempt: 'Retry', outcome: '19 steps passed' })
})

test('Review separates guidance, recorded instructions, questions and actionable findings', () => {
  const coding = turn('coding', 'Changed timing', { threadId: 'writer' })
  const report = turn('review', 'Which field?', { threadId: 'reader' })
  const active = reviewChat(visits({ stage: 'verifying', turns: [coding] })[3])
  assert.equal(active.status, 'Checking the implementation against requirements')
  assert.equal(active.canStop, true)
  assert.equal(active.placeholder, 'Guide this review…')
  const guide = reviewChat(
    visits({
      stage: 'verifying',
      turns: [coding, { ...report, elapsedMs: null, canSteer: true }],
    })[3],
  )
  assert.equal(guide.placeholder, 'Guide this review…')
  const ready = reviewChat(visits({ turns: [coding, report], check: 'patch' })[3])
  assert.equal(ready.canChange, true)
  assert.equal(ready.sendMode, 'ask a question')
  assert.match(ready.detail, /No runtime tests run/)
  const blocked = reviewChat(
    visits({
      stage: 'failed',
      stoppedAt: 'verifying',
      reviewBlock: 1,
      turns: [coding, report],
    })[3],
  )
  assert.equal(blocked.blocked, true)
  assert.equal(blocked.canChange, true)
  assert.equal(blocked.ready, false)
  const prior = reviewChat(
    visits({
      repairs: [{ from: 'verifying', tree: 'old' }],
      turns: [coding, report],
    })[3],
  )
  assert.equal(prior.status, 'Earlier review · Initial attempt')
  assert.equal(prior.ready, false)
  assert.equal(prior.canChange, false)
})

test('Unverified reviews cannot offer approval in the session list or any stage prompt', () => {
  for (const invalid of [
    { check: 'auto' },
    { tree: '' },
    { checks: '' },
    { patch: '' },
    { specKit: { ...review.specKit, review: '' } },
    { repairPaused: true },
  ]) {
    const [, coding, testing, visit] = visits(invalid)
    assert.equal(visit.status, 'Verification out of date')
    assert.equal(reviewChat(visit).ready, false)
    assert.equal(reviewChat(visit).status, visit.status)
    assert.equal(codingChat(coding).status, visit.status)
    assert.equal(testingChat(testing).status, visit.status)
    assert.equal(reviewDetails(visit).action, 'Check verification')
  }
})

test('one task preserves interleaved planning, edits, repairs and delivery across reload', () => {
  const [run] = sampleFactory(1000000).runs
  const make = (role, started, extra = {}) => ({
    role,
    attempt: 0,
    started,
    elapsedMs: 20,
    activity: [],
    input: 'Worker instruction',
    output: role,
    ...extra,
  })
  run.stage = 'approved'
  run.branch = 'span/local'
  run.repairs = [{ from: 'checking', feedback: 'boundary', summary: 'Initial', tree: 'old' }]
  run.turns = [
    make('intake', 1),
    make('coding', 10),
    make('testing', 10, { testPlan: true }),
    make('testing', 50),
    make('coding', 75, { attempt: 1, changedFiles: { count: 1, paths: ['timing.ts'] } }),
    make('testing', 100, { attempt: 1 }),
    make('review', 125, { attempt: 1 }),
    make('coding', 150, { attempt: 1, discussion: true, userMessage: true }),
    make('delivery', 175, { attempt: 1 }),
  ]
  const { visits } = sessionTrace([run])
  const entries = taskTurns(visits)
  assert.deepEqual(
    entries.map(({ turn }) => turn),
    run.turns.slice(1),
  )
  assert.deepEqual(taskTurns(sessionTrace([structuredClone(run)]).visits), entries)
  assert.deepEqual(entries.map((e) => e.section).filter(Boolean), [
    'Coding · Tasks approved',
    'Testing',
    'Coding · Repair 1',
    'Testing · Repair 1',
    'Review · Repair 1',
    'Delivery · Repair 1',
  ])
  assert.equal(entries.filter((e) => e.files).length, 1)
  assert.equal(entries.filter((e) => e.delivery).length, 1)
  assert.match(entries[3].progress, /check failed/)
  assert.deepEqual(
    entries.filter((e) => e.progress),
    [entries[3]],
  )
  assert.equal(replyTarget(entries[2].visit), 'Testing')
  assert.equal(replyTarget(entries[4].visit), 'Testing · Repair 1')
  assert.equal(replyTarget(entries[5].visit), 'Review · Repair 1')
  assert.equal(taskVisit(visits, visits[0].id).stage.name, 'Delivery')
  const rows = taskRows(visits, 1000000, 'coding')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].visit.index, 4)
})

test('browser recovery needs a successful final attempt for each viewport', () => {
  const failure = { viewport: 'mobile', passed: false }
  const success = { viewport: 'mobile', passed: true }
  const desktop = { viewport: 'desktop', passed: true }
  assert.equal(recoveredRecordings([success, desktop]), false)
  assert.equal(recoveredRecordings([failure, desktop]), false)
  assert.equal(recoveredRecordings([failure, desktop, success]), true)
  assert.equal(recoveredRecordings([failure, desktop, success, failure]), false)
  assert.equal(failureClue('noise\nnot ok 3\n  Expected 5, received 1'), 'Expected 5, received 1')
  assert.equal(failureClue('passing'), undefined)
})

test('a connection retry replaces the current progress message only while active', () => {
  const run = {
    ...review,
    stage: 'verifying',
    events: ['Waiting for connection…'],
    turns: [turn('review', '', { elapsedMs: null, started: 100 })],
  }
  assert.equal(runStatus(run), 'Reconnecting to Codex…')
  assert.match(taskTurns(visits(run))[0].progress, /retry automatically/)
  assert.equal(runStatus({ ...run, stage: 'failed' }), 'Failed')
  run.events.push('Connected')
  assert.doesNotMatch(taskTurns(visits(run))[0].progress, /retry automatically/)
})

test('parallel workers share a row and follow the remaining active worker', () => {
  const [run] = sampleFactory(1000000).runs
  run.stage = 'coding'
  run.turns = ['coding', 'testing'].map((role) => ({
    role,
    attempt: 0,
    started: 45,
    elapsedMs: null,
    activity: [],
    testPlan: role === 'testing',
  }))
  run.turns[0].elapsedMs = 15
  const { visits } = sessionTrace([run])
  assert.equal(taskRows(visits, 1000000, '').length, 1)
  assert.equal(taskVisit(visits).index, 2)
  assert.deepEqual(
    taskTurns(visits).map((t) => t.pending),
    [false, true],
  )
})

test('a failed local branch attempt returns to Review with the reason and no success receipt', () => {
  const [run] = sampleFactory(1000000).runs
  run.error = 'Branch already exists.'
  run.turns = [{ role: 'delivery', attempt: 0, started: 10, elapsedMs: 3, activity: [], output: 'Notes' }]
  const { visits } = sessionTrace([run])
  const chat = reviewChat(taskVisit(visits))
  assert.equal(chat.status, 'Delivery failed')
  assert.equal(chat.detail, run.error)
  assert.equal(chat.ready, true)
  assert.equal(taskTurns(visits)[0].delivery, false)
})

test('one foreground step follows the run, including parallel work, repairs and local delivery', () => {
  const [run] = sampleFactory(1000000).runs
  const current = () =>
    runSteps(run)
      .filter((s) => s.state === 'current' || s.state === 'blocked')
      .map((s) => s.name)
  run.stage = 'planning'
  assert.deepEqual(current(), ['Intake'])
  run.stage = 'coding'
  run.turns = [
    turn('coding', '', { elapsedMs: null }),
    turn('testing', '', { testPlan: true, elapsedMs: null }),
  ]
  const { visits } = sessionTrace([run])
  assert.equal(taskVisit(visits, visits[2].id), visits[1])
  assert.deepEqual(current(), ['Coding'])
  assert.equal(runSteps(run)[2].state, 'upcoming')
  run.turns[0].elapsedMs = 10
  assert.equal(taskVisit(visits, visits[1].id), visits[2])
  run.stage = 'checking'
  assert.deepEqual(current(), ['Testing'])
  run.stage = 'failed'
  run.stoppedAt = 'checking'
  assert.equal(runSteps(run)[2].state, 'blocked')
  run.stage = 'coding'
  run.repairs = [{ from: 'checking', feedback: 'retry' }]
  assert.deepEqual(current(), ['Coding'])
  run.stage = 'review'
  run.tree = ''
  assert.equal(runSteps(run)[2].state, 'outdated')
  assert.equal(runSteps(run)[3].state, 'blocked')
  run.stage = 'approving'
  assert.deepEqual(current(), ['Delivery'])
  run.stage = 'approved'
  run.branch = 'span/local'
  assert.ok(runSteps(run).every((s) => s.state === 'complete'))
})

test('Coding counts implementation work only and never carries its count into later stages', () => {
  const [run] = sampleFactory(1000000).runs
  const draft = run.specKit.revisions[run.specKit.approved - 1].documents
  draft.tasks += '\n- [ ] T003 [Testing] Run node --test'
  run.stage = 'coding'
  run.turns = [turn('coding', '', { elapsedMs: null, preview: 'T001–T002 are implemented. Checking now.' })]
  assert.equal(codingProgress(structuredClone(run)), '2/2 tasks')
  run.turns[0].preview = 'T001–T003 are implemented.'
  assert.equal(codingProgress(run), '2 tasks')
  draft.tasks +=
    '\n- [ ] T004 [US1] Execute npm test\n- [ ] T005 [Testing] Write coverage and run node --test'
  assert.equal(codingProgress(run), '3 tasks')
  draft.tasks += '\n- [ ] T006 [US1] Plan a browser flow for search\n- [ ] T007 Capture a screen recording'
  assert.equal(codingProgress(run), '3 tasks')
  run.events = ['Coding completed 3 of 7 tasks · Testing will verify T003, T004, T006, T007']
  for (const stage of ['checking', 'verifying', 'review', 'approving', 'approved', 'failed']) {
    assert.equal(codingProgress({ ...run, stage }), undefined)
  }
  run.repairs = [{ from: 'checking' }]
  assert.equal(codingProgress(run), undefined)
})

test('Testing follows actual commands and their results, even for patch-only and autonomous work', () => {
  const status = (check, extra) =>
    testingChat(
      visits({ stage: 'checking', check, turns: [turn('testing', '', { elapsedMs: null, ...extra })] })[2],
    ).status
  const command = (id, status) => ({
    activity: [{ tool: { id, status, result: status === 'completed' ? '# pass 7' : '' } }],
  })
  assert.equal(status('node', command('span-node_test', 'completed')), 'Reviewing test results')
  assert.equal(status('patch', command('span-git_diff_check', 'running')), 'Checking the patch')
  assert.equal(status('npm', command('span-npm_test', 'running')), 'Running automated tests')
  const evidence = {
    tree: 't',
    generation: 1,
    plan: [{ id: 'browser', required: true }],
    results: [{ id: 'browser', status: 'running', tree: 't', generation: 1 }],
  }
  assert.equal(status('auto', { evidence }), 'Running browser tests')
  assert.equal(status('auto', {}), 'Selecting checks')
})

test('Intake and Delivery describe the work and respect the local branch boundary', () => {
  const planning = { ...review, stage: 'planning', specKit: { revisions: [] } }
  assert.equal(intakeStatus(planning), 'Considering your message')
  assert.equal(
    intakeStatus({ ...planning, specKit: { ...planning.specKit, designAgreed: true } }),
    'Preparing the specification, plan and tasks',
  )
  assert.equal(intakeStatus({ ...planning, specKit: undefined }), 'Preparing the implementation plan')
  assert.equal(intakeStatus({ ...review, stage: 'preparing' }), 'Setting up the workspace')
  const pending = { ...review, stage: 'approving', turns: [turn('delivery', '', { elapsedMs: null })] }
  assert.equal(deliveryStatus(pending), 'Preparing the pull request draft')
  pending.turns[0].elapsedMs = 100
  assert.equal(deliveryStatus(pending), 'Creating the local branch')
  assert.equal(deliveryStatus(delivered), 'Local branch ready')
})

test('Coding previews follow Git hunk coordinates without assigning the current patch to an older edit', () => {
  const patch = [
    'diff --git a/demo.ts b/demo.ts',
    '--- a/demo.ts',
    '+++ b/demo.ts',
    '@@ -7,2 +7,3 @@',
    ' context',
    '-old',
    '+new',
    '+',
    '@@ -42 +43 @@',
    '-old line',
    '+new line',
    '\\ No newline at end of file',
    '',
  ].join('\n')
  const chunks = diffChunks(patch)
  assert.deepEqual(
    chunks.map((c) => c.lineNumber),
    [7, 8, 8, 9, 42, 43],
  )
  assert.deepEqual(
    chunks.map((c) => c.value),
    ['context', 'old', 'new', '', 'old line', 'new line'],
  )
  const files = { count: 1, paths: ['demo.ts'] }
  const first = turn('coding', 'First', { changedFiles: files })
  const latest = turn('coding', 'Latest', { changedFiles: files })
  const visit = visits({
    patch,
    turns: [first, latest, turn('coding', 'Explained', { discussion: true })],
  })[1]
  assert.deepEqual(codingDiff(visit, first, files), [])
  assert.deepEqual(codingDiff(visit, latest, files)[0].chunks, chunks)
  assert.deepEqual(codingDiff(visit, latest, { count: 1, paths: ['other.ts'] }), [])
})

test('Coding keeps disjoint file diffs on the turns that changed them', () => {
  const file = (path) =>
    'diff --git a/' +
    path +
    ' b/' +
    path +
    '\n--- a/' +
    path +
    '\n+++ b/' +
    path +
    '\n@@ -1 +1 @@\n-old\n+new\n'
  const turns = ['a.ts', 'b.ts'].map((path) =>
    turn('coding', 'Updated', { changedFiles: { count: 1, paths: [path] } }),
  )
  const visit = visits({ patch: file('a.ts') + file('b.ts'), turns })[1]
  assert.deepEqual(
    turns.map((t) => codingDiff(visit, t, t.changedFiles).map((f) => f.path)),
    [['a.ts'], ['b.ts']],
  )
})

test('Retry Review only reuses the latest checked candidate after a worker failure', () => {
  const test = turn('testing', 'Tests passed', { checked: true, checkedTree: 'candidate' })
  const stopped = turn('review', 'Worker stopped')
  const retry = (changes = {}) =>
    reviewChat(
      visits({
        stage: 'failed',
        stoppedAt: 'verifying',
        check: 'node',
        specKit: undefined,
        turns: [test, stopped],
        base: 'base',
        tree: 'candidate',
        checks: 'passed',
        ...changes,
      })[3],
    ).canRetry
  assert.equal(retry(), true)
  for (const change of [
    { tree: 'different' },
    { reviewBlock: 1 },
    { repairPaused: true },
    { stoppedAt: 'checking' },
    { turns: [stopped] },
    { turns: [test, { ...stopped, checked: true }] },
    { check: 'auto' },
    { checks: '' },
  ])
    assert.equal(retry(change), false)
})

test('Review displays only public progress from streamed and saved structured commentary', () => {
  assert.equal(reviewCommentary('Checking coverage'), 'Checking coverage')
  assert.equal(reviewCommentary('{"assessments":[],"report":"Check'), '')
  assert.equal(reviewCommentary('{"report":"","verdict":"blocked"}'), '')
  assert.equal(
    reviewCommentary('{"lesson":"internal","report":"Checking coverage","verdict":"blocked"}'),
    'Checking coverage',
  )
})

test('Testing keeps the live terminal and hands off once to results while the browser runs', () => {
  for (const [name, command] of [
    ['node_test', 'node --test'],
    ['npm_test', 'npm test'],
    ['git_diff_check', 'git diff --cached --check HEAD --'],
  ]) {
    const runner = { name, id: 'span-' + name, arguments: '{}', status: 'running' }
    const evidence = (tool) =>
      testingEvidence({ check: 'node' }, turn('testing', '', { activity: [{ tool }] }))
    const live = testingTools([runner], evidence(runner), true)
    assert.equal(live.showResults, false)
    const label = toolSummary(live.tools[0], true)
    assert.equal(label.running, true)
    assert.equal(label.icon, 'shell')
    assert.equal(label.command, command)
    assert.equal(testingTools([runner], evidence(runner), false).tools.length, 0)
    assert.equal(testingTools([], evidence(runner), true).showResults, true)
    const browser = { name: 'run_playwright', id: 'video', arguments: '{}', status: 'running' }
    for (const status of ['completed', 'interrupted']) {
      const result = { ...runner, status, result: '# pass 4' }
      const next = testingTools([result, browser], evidence(result), true)
      assert.deepEqual(next, { tools: [browser], showResults: true })
      assert.equal(toolSummary(next.tools[0], true).icon, 'web')
      assert.equal(toolSummary(next.tools[0], false).running, false)
    }
  }
})

test('A recording retry is distinct from a blocked integrity check needing a Coding edit', () => {
  const plan = ['integrity', 'npm', 'browser'].map((id) => ({ id, applicable: true, required: true }))
  const results = plan.map(({ id }) => ({
    id,
    tree: 'checked',
    generation: 2,
    status: id === 'browser' ? 'failed' : 'passed',
    detail: id,
  }))
  const state = () =>
    visits({
      check: 'auto',
      verification: { generation: 2 },
      stage: 'failed',
      stoppedAt: 'checking',
      tree: 'checked',
      turns: [
        turn('coding', 'Edited', { threadId: 'coder' }),
        turn('testing', 'Stopped', {
          automated: true,
          evidence: { tree: 'checked', generation: 2, plan, results },
        }),
      ],
    })
  assert.match(testingChat(state()[2]).placeholder, /Retry recording/)
  assert.equal(codingChat(state()[1]).mode, 'ask')
  const retry = state()[2]
  const last = retry.run.turns.at(-1)
  last.automated = false
  last.recordingRequired = true
  results[2].status = 'blocked'
  assert.equal(testingChat(retry).mode, 'rerun')
  results[2].generation = 1
  assert.equal(testingChat(retry).mode, 'transcript')
  results[2].generation = 2
  results[2].status = 'failed'
  results[1].reusedFrom = 1
  assert.match(testingChat(state()[2]).placeholder, /Retry recording/)
  results[0].status = 'blocked'
  assert.doesNotMatch(testingChat(state()[2]).placeholder, /Retry recording/)
  assert.equal(codingChat(state()[1]).mode, 'edit')
  results[0].tree = 'other'
  assert.equal(codingChat(state()[1]).mode, 'ask')
})
