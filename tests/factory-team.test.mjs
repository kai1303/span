import assert from 'node:assert/strict'
import test from 'node:test'
import { sampleFactory } from '../src/domains/factory/example.ts'
import { sessionTrace } from '../src/domains/factory/model.ts'
import { factoryTeam, sessionActivity } from '../src/domains/factory/team.ts'

const [review, approved] = sampleFactory(10000000).runs
const team = (...runs) => factoryTeam(sessionTrace(runs).visits)

test('team opens the current patch only when review is ready', () => {
  const [request, done] = team(review, approved, { ...approved, id: 'another', created: 0 })
  assert.equal(request.section, 'Changes')
  assert.equal(request.id, review.id + ':3')
  assert.equal(done.id, approved.id + ':4')
  assert.equal(team(review, approved, { ...approved, id: 'another', created: 0 }).length, 2)
  for (const invalid of [{ patch: '' }, { error: 'Branch exists' }]) {
    const [row] = team({ ...review, ...invalid })
    assert.equal(row.section, undefined)
    assert.equal(row.label, 'Open review')
  }
  assert.deepEqual(team({ ...review, stage: 'cancelled' }), [])
  assert.equal(team({ ...review, stage: 'specReview' })[0].label, 'Open Intake')
})

test('parallel work respects the stage filter and completed handoffs', () => {
  const coding = { role: 'coding', attempt: 0 }
  const testing = { role: 'testing', attempt: 0, testPlan: true }
  const run = { ...review, stage: 'coding', turns: [coding, testing] }
  assert.deepEqual(
    team(run).map((r) => r.name),
    ['Coding', 'Testing'],
  )
  assert.deepEqual(
    factoryTeam(sessionTrace([run]).visits, 'Coding').map((r) => r.id),
    [run.id + ':1'],
  )
  assert.deepEqual(
    team({ ...run, turns: [{ ...coding, elapsedMs: 400 }, testing] }).map((r) => r.name),
    ['Testing'],
  )
  assert.deepEqual(
    team({ ...review, turns: [{ ...coding, discussion: true }] }).map((r) => r.name),
    ['Coding'],
  )
})

test('errors identify the failed stage without turning a reconnect or an approval into a failure', () => {
  const failed = { ...review, stage: 'failed', stoppedAt: 'checking', error: 'Upload timed out' }
  const [error, waiting, done] = team({ ...failed, id: 'failed' }, review, approved)
  assert.equal(error.state, 'error')
  assert.equal(error.name, 'Testing')
  assert.equal(error.prompt, failed.error)
  assert.equal(error.section, undefined)
  assert.equal(waiting.state, 'waiting')
  assert.equal(done.state, 'done')
  assert.equal(team({ ...review, error: 'Branch exists' })[0].state, 'error')
  assert.equal(
    team({ ...review, stage: 'checking', events: ['Waiting for connection…'] })[0].state,
    'working',
  )
  assert.equal(team({ ...approved, stage: 'approving' })[0].id, team(approved)[0].id)
})

test('Explorer follows the team state for active runs and keeps historical results distinct', () => {
  for (const run of [
    review,
    approved,
    { ...review, stage: 'specReview' },
    { ...review, stage: 'checking' },
    { ...review, stage: 'failed', stoppedAt: 'checking', error: 'Timeout' },
    { ...review, error: 'Delivery failed' },
    { ...review, turns: [{ role: 'coding', attempt: 0, discussion: true }] },
  ]) {
    assert.equal(sessionActivity(run), team(run)[0].state)
  }
  assert.equal(sessionActivity({ ...review, stage: 'cancelled' }), 'stopped')
  assert.equal(sessionActivity({ ...approved, created: 0 }), 'done')
})
