import test from 'node:test'
import assert from 'node:assert/strict'
import {
  archive,
  changedFields,
  conversation,
  copyProfile,
  defaults,
  duplicate,
  handoff,
  performanceSummary,
  permitted,
  playgroundJob,
  snapshot,
} from '../src/domains/workspace/studioFeatures.ts'
import { emptyStudio, suiteJobs } from '../src/domains/workspace/studioRequests.ts'

const profile = { name: 'Reviewer', agent: 'codex', instructions: 'Check release readiness' }
const context = { input: 'Check the gate', knowledge: 'Private guide', memory: 'Private notes', tools: true }
const base = snapshot(profile, { ...emptyStudio, ...context })
const run = {
  number: 1,
  request: { agent: 'codex', question: 'Gate' },
  input: context.input,
  status: 'Completed',
  output: 'Open',
}

test('skills and links are versioned and skills stay with the selected provider', () => {
  const skill = { name: 'review', id: 'a'.repeat(64), agent: 'codex' }
  const links = ['repo:demo/span']
  const selected = snapshot(profile, { ...emptyStudio, ...context, skill, links })
  assert.deepEqual(changedFields(base, selected), ['Sources', 'Skill'])
  assert.deepEqual(archive(selected, base, [], 42)[0].links, links)
  assert.deepEqual(playgroundJob(profile, { ...context, skill }, []).request.skill, skill)
  assert.equal(
    playgroundJob({ ...profile, agent: 'claude' }, { ...context, skill }, []).request.skill,
    undefined,
  )
  assert.deepEqual(
    suiteJobs(profile, { ...context, skill }, [{ name: 'A', input: 'review', expected: '' }])[0].request
      .skill,
    skill,
  )
})

test('versions only track profile configuration changes and retain five earlier drafts', () => {
  assert.equal(archive(base, { ...base }, [], 42).length, 0)
  let versions = []
  for (let n = 1; n <= 8; n++) versions = archive(base, { ...base, memory: 'Edit ' + n }, versions, n)
  assert.deepEqual(
    versions.map((v) => v.number),
    [8, 7, 6, 5, 4],
  )
  assert.deepEqual(
    changedFields(base, { ...base, permissions: { ...defaults, knowledge: false }, memory: 'changed' }),
    ['Memory', 'Permissions'],
  )
  assert.equal(versions[0].history, undefined)
  assert.equal(versions[0].permissions.tools, undefined)
})

test('permission choices apply to tests and suites without deleting source data', () => {
  const effective = permitted(context, {
    knowledge: false,
    memory: false,
    workspace: false,
    delegation: false,
  })
  const job = playgroundJob(profile, effective, [])
  assert.deepEqual(Object.keys(job.request).sort(), ['agent', 'question'])
  assert.ok(!job.request.question.includes('Private'))
  assert.ok(
    !JSON.stringify(suiteJobs(profile, effective, [{ name: 'Gate', input: 'Check', expected: '' }])).includes(
      'Private',
    ),
  )
  assert.equal(context.memory, 'Private notes')
})

test('follow-ups include only their latest three ancestors and fit the API question bound', () => {
  const history = Array.from({ length: 5 }, (_, i) => ({
    ...run,
    number: i + 1,
    parent: i,
    input: 'Q' + i + 'a'.repeat(3997),
    output: 'b'.repeat(32000),
  }))
  const turns = conversation(history, 5)
  assert.deepEqual(
    turns.map((t) => t.number),
    [3, 4, 5],
  )
  const job = playgroundJob(
    { ...profile, instructions: 'x'.repeat(800) },
    { ...context, input: 'y'.repeat(4000), memory: 'z'.repeat(2000) },
    turns,
  )
  assert.equal(job.parent, 5)
  assert.ok(job.request.question.length <= 12000)
  assert.ok(!job.request.question.includes('Q1'))
  assert.deepEqual(conversation([{ ...run, delegate: 'Other' }], 1), [])
})

test('delegation shares only the edited excerpt, task and receiving instructions', () => {
  const target = { name: 'Analyst', agent: 'gemini', instructions: 'Summarize risks' }
  const job = handoff({ ...run, output: 'private reply' }, target, ' Review ', 'Chosen excerpt')
  assert.deepEqual(job.request, {
    agent: 'gemini',
    question: 'Summarize risks\n\nTest input\nReview',
    quote: 'Chosen excerpt',
  })
  assert.equal(job.parent, 1)
  assert.equal(job.delegate, 'Analyst')
})

test('duplicates start with separate history and no tool grants', () => {
  const data = duplicate({
    ...emptyStudio,
    knowledge: 'Guide',
    history: [run],
    versions: [base],
    permissions: { ...defaults, delegation: true },
  })
  assert.deepEqual(data.history, [])
  assert.equal(data.versions, undefined)
  assert.equal(data.permissions.delegation, false)
  assert.equal(data.permissions.workspace, false)
  assert.equal(copyProfile(profile, { a: { ...profile, name: 'Reviewer copy' } }).name, 'Reviewer copy 2')
})
test('analytics distinguishes unknown prices and legacy durations from measured zero', () => {
  const totals = performanceSummary(
    [
      { ...run, elapsed: 0 },
      { ...run, elapsed: 300 },
      { ...run, request: { agent: 'gemini', question: 'Gate' } },
    ],
    { codex: { input: 1, output: 2 } },
  )
  assert.equal(totals.median, 150)
  assert.equal(totals.priced, 2)
  assert.equal(totals.cost, 0.000006)
  assert.equal(totals.rows[2].cost, undefined)
})
