import assert from 'node:assert/strict'
import test from 'node:test'
import { sampleFactory } from '../src/domains/factory/example.ts'
import { sessionTrace } from '../src/domains/factory/model.ts'
import { testResult, traceSteps, traceVisit } from '../src/domains/factory/runTrace.ts'

const [review, delivered] = sampleFactory(10000).runs
function phases(changes) {
  const { visits } = sessionTrace([{ ...review, ...changes }])
  return traceSteps(visits).map((step) => step.state)
}

test('run trace distinguishes awaiting approval, stale evidence, and delivered work', () => {
  assert.deepEqual(phases({}), ['complete', 'complete', 'complete', 'waiting', 'upcoming'])
  assert.deepEqual(phases({ tree: '' }).slice(2), ['outdated', 'blocked', 'upcoming'])
  assert.deepEqual(phases(delivered), Array(5).fill('complete'))
  assert.deepEqual(phases({ stage: 'failed', stoppedAt: 'checking' }).slice(2), [
    'blocked',
    'upcoming',
    'upcoming',
  ])
})

test('replay keeps the failed testing attempt distinct from its successful repair', () => {
  const repairs = [{ from: 'checking', feedback: 'Fix the failing tests', summary: '', tree: '' }]
  const { visits } = sessionTrace([{ ...review, repairs }])
  assert.deepEqual(visits.filter((v) => v.index === 2).map(testResult), ['fail', 'pass'])
})

test('a test plan can run in parallel but never completes verification', () => {
  const turns = [
    { role: 'coding', attempt: 0, elapsedMs: null },
    { role: 'testing', attempt: 0, testPlan: true, elapsedMs: null },
  ]
  assert.deepEqual(phases({ stage: 'coding', turns }).slice(1, 3), ['working', 'working'])
  turns[1].elapsedMs = 400
  assert.deepEqual(phases({ stage: 'coding', turns }).slice(1, 3), ['working', 'waiting'])
  turns[0].elapsedMs = 500
  assert.deepEqual(phases({ stage: 'checking', turns }).slice(1, 3), ['complete', 'working'])
})

test('a repair resets the current lane even when the original attempt reached review', () => {
  assert.deepEqual(phases({ stage: 'coding', repairs: [{ from: 'verifying' }] }), [
    'complete',
    'working',
    'upcoming',
    'upcoming',
    'upcoming',
  ])
  assert.deepEqual(phases({ error: 'Delivery failed' }).slice(-2), ['blocked', 'blocked'])
})

test('timeline keeps gaps, concurrent turns and zero durations without inventing missing values', () => {
  const turns = [
    { role: 'coding', attempt: 0, started: 300, elapsedMs: 150 },
    { role: 'testing', attempt: 0, started: 320, elapsedMs: 0, testPlan: true },
    { role: 'coding', attempt: 0, started: 900, elapsedMs: 200 },
  ]
  const { visits } = sessionTrace([{ ...review, turns }])
  const [intake, coding, testing] = visits.map(traceVisit)
  assert.deepEqual(intake.segments, [])
  assert.deepEqual(coding.segments, [
    { start: 300, ms: 150 },
    { start: 900, ms: 200 },
  ])
  assert.deepEqual(testing.segments, [{ start: 320, ms: 0 }])
})
