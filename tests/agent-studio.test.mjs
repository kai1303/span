import test from 'node:test'
import assert from 'node:assert/strict'
import {
  blankTest,
  testRequest,
  recentRuns,
  emptyStudio,
  runChanges,
  suiteJobs,
  suiteProblem,
  scenarioResult,
} from '../src/domains/workspace/studioRequests.ts'
import { applyProfile, profileProblem, starters } from '../src/domains/workspace/agentProfiles.ts'
import { draftAutomation, templates } from '../src/domains/workspace/automation.ts'
import { sampleAutomations, sampleStudio } from '../src/domains/workspace/sampleAutomations.ts'
import { contributorRoute } from '../src/shell/contributorNavigation.ts'
import { readRoute } from '../src/shell/navigation.ts'

test('Studio and the workflow builder are role-local extensions with profile deep links', () => {
  for (const route of [readRoute, contributorRoute]) {
    assert.equal(route('#/agent-studio').page.group, 'Extensions')
    assert.equal(route('#/workflow-builder?profile=test').page.extensionQuery, 'profile=test')
  }
})
test('profile selection copies instructions but resets permissions even on the same provider', () => {
  const profile = { ...starters[0], agent: 'codex' }
  const existing = {
    ...draftAutomation('codex', [{ id: 'googlecalendar' }], templates[1]),
    enabled: true,
    calendarDetails: true,
  }
  const updated = applyProfile(existing, profile)
  assert.equal(updated.enabled, false)
  assert.equal(updated.calendarDetails, false)
  assert.deepEqual(updated.sources, [])
  assert.equal(updated.name, existing.name)
  assert.equal(updated.frequency, existing.frequency)
  assert.equal(updated.instructions, profile.instructions)
  assert.equal(existing.sources.length, 1)
  assert.equal(profileProblem(profile, { a: profile }, 'a'), '')
  assert.ok(profileProblem({ ...profile, name: ' CODE REVIEWER ' }, { a: profile }))
})
test('example profiles and workflows cannot grant live runs', () => {
  const { data } = sampleAutomations('')
  const config = { ...data.rules[0].config, enabled: true }
  const next = sampleAutomations('', { method: 'POST', body: JSON.stringify(config) }).data
  assert.equal(next.rules.at(-1).config.enabled, false)
  assert.throws(() => sampleAutomations('/demo/runs', { method: 'POST' }))
})

test('Playground keeps reference text separate and requires Codex and opt-in for workspace tools', () => {
  const profile = { ...starters[0], agent: 'codex' }
  const input = 'Compare this change'
  const plain = testRequest(profile, { ...blankTest, input })
  assert.deepEqual(plain, { agent: 'codex', question: profile.instructions + '\n\nTest input\n' + input })
  const context = { knowledge: ' Runbook excerpt ', input, memory: 'Release A', tools: true }
  const request = testRequest(profile, context)
  assert.equal(request.quote, 'Runbook excerpt')
  assert.equal(request.spanMcp, true)
  assert.match(request.question, /Agent notes\nRelease A/)
  assert.ok(!request.question.includes('Runbook excerpt'))
  assert.equal(testRequest({ ...profile, agent: 'claude' }, context).spanMcp, undefined)
  assert.deepEqual(testRequest(profile, { ...blankTest, input }), plain)
})

test('suite snapshots each input with tools off and checks saved replies independently', () => {
  const profile = { ...starters[0], agent: 'codex' }
  const cases = [
    { name: 'Gate', input: 'Check PR', expected: 'Review' },
    { name: 'Notes', input: 'Summarize', expected: '' },
  ]
  const jobs = suiteJobs(
    profile,
    { ...blankTest, tools: true, memory: 'Be brief', knowledge: 'Guide' },
    cases,
  )
  assert.equal(jobs.length, 2)
  assert.equal(jobs[0].request.spanMcp, undefined)
  assert.equal(jobs[0].request.quote, 'Guide')
  assert.match(jobs[1].request.question, /Be brief\n\nTest input\nSummarize$/)
  assert.ok(!jobs[0].request.question.includes('Review'))
  const run = { ...jobs[0], status: 'Completed', output: 'Needs REVIEW' }
  assert.equal(scenarioResult(run), 'Matched')
  assert.equal(scenarioResult({ ...run, output: 'Okay' }), 'No match')
  assert.equal(scenarioResult({ ...run, status: 'Stopped' }), 'Stopped')
  assert.equal(scenarioResult({ ...run, ...jobs[1] }), 'Completed')
  assert.ok(suiteProblem([cases[0], { ...cases[1], name: ' gate ' }]))
  assert.ok(suiteProblem([{ ...cases[0], input: ' ' }]))
  assert.ok(suiteProblem(Array.from({ length: 11 }, (_, i) => ({ ...cases[0], name: String(i) }))))
})

test('run comparison separates input edits from changes in the agent prompt', () => {
  const profile = { ...starters[0], agent: 'codex' }
  const run = (context) => ({
    input: context.input,
    request: testRequest(profile, { ...blankTest, ...context }),
    status: 'Completed',
    output: 'Ready',
    error: '',
  })
  const first = run({ input: 'A' })
  assert.deepEqual(runChanges(first, first), [])
  assert.deepEqual(runChanges(first, run({ input: 'B\n\nTest input\nC' })), ['Input'])
  const updated = run({ input: 'A', knowledge: 'Policy', memory: 'Use bullet points', tools: true })
  assert.deepEqual(runChanges(first, updated), ['Instructions or memory', 'Knowledge', 'Span MCP'])
  const failed = { ...first, status: 'Failed', error: 'Unavailable', output: '' }
  assert.deepEqual(runChanges(first, failed), ['Status', 'Response', 'Error'])
})

test('test history keeps the latest ten results and bounds long responses without changing the original', () => {
  const run = { output: '💡'.repeat(32001), error: '', number: 11 }
  const history = Array.from({ length: 10 }, (_, index) => ({ number: 10 - index }))
  const next = recentRuns(run, history)
  assert.deepEqual(
    next.map((r) => r.number),
    [11, 10, 9, 8, 7, 6, 5, 4, 3, 2],
  )
  assert.equal(Array.from(next[0].output).length, 32000)
  assert.ok(next[0].output.endsWith('…'))
  assert.equal(Array.from(run.output).length, 32001)
})

test('sample profiles isolate private context from workflows, other agents and recreated profiles', () => {
  const profile = { ...starters[1], agent: 'codex' }
  const studio = { ...emptyStudio, memory: 'Only for this agent', knowledge: 'Service guide' }
  const options = { method: 'POST', body: JSON.stringify({ profile, studio }) }
  const listing = sampleAutomations('/profiles', options).data
  const id = Object.keys(listing.profiles).find((key) => listing.profiles[key].name === profile.name)
  assert.deepEqual(listing.profiles[id], profile)
  assert.deepEqual(sampleStudio(id).studio, studio)
  assert.deepEqual(sampleStudio('analyst').studio, emptyStudio)
  sampleAutomations('/profiles/' + id, { method: 'DELETE' })
  assert.throws(() => sampleStudio(id))
})
