import test from 'node:test'
import assert from 'node:assert/strict'
import { stageFlow, deliverySignals, sessionClock } from '../src/domains/factory/stageFlow.ts'
const visit = (role, started, extra = {}) => ({ role, started, elapsedMs: 10, attempt: 0, ...extra })
const session = (turns, extra = {}) => ({ turns, usage: [], repairs: [], stage: 'review', ...extra })

test('counts linked Codex turns independently of visits, automated checks and token coverage', () => {
  const r = session(
    [visit('intake', 0), visit('coding', 15, { elapsedMs: null }), visit('testing', 20, { automated: true })],
    {
      usage: [
        { visit: 0, role: 'intake', complete: false },
        { visit: 0, role: 'intake' },
        { visit: 1, role: 'review' },
        { role: 'coding' },
      ],
    },
  )
  const f = stageFlow([r])
  assert.deepEqual(
    f.stages.map((s) => [s.visits, s.turns, s.automatic, s.unattributed]),
    [
      [1, 2, 0, 0],
      [1, 0, 0, 1],
      [1, 0, 1, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
  )
  assert.equal(f.stages[1].measured, 0)
  assert.equal(f.edges[1].measured, 0)
})
test('groups actual reasons per route and separates same-stage work from backward handoffs', () => {
  const r = session(
    [
      visit('coding', 0),
      visit('testing', 15, { issue: { blocked: 'integrity' } }),
      visit('coding', 32),
      visit('testing', 42, { issue: { failed: 'build' } }),
      visit('coding', 62, { attempt: 1 }),
      visit('coding', 72, { attempt: 1, discussion: true, followUp: true }),
    ],
    { repairs: ['checking'] },
  )
  const f = stageFlow([r, session([visit('delivery', 100)])])
  assert.deepEqual([f.handoffs, f.returns, f.repeats], [4, 2, 1])
  assert.deepEqual(
    f.edges.map((e) => e.gap),
    [5, 17, 0],
  )
  assert.deepEqual(
    [...f.edges[1].reasons],
    [
      ['Integrity blocked', 1],
      ['Build failed', 1],
    ],
  )
  assert.equal(f.edges[1].sessions.size, 1)
  assert.equal(f.edges[2].reasons.get('Follow-up requested'), 1)
})
test('uses the repair log for review returns and preserves missing or overlapping times as unknown', () => {
  const r = session(
    [
      visit('review', null, { issue: 'startup' }),
      visit('review', 20, { passed: false }),
      visit('coding', 25, { attempt: 1 }),
      visit('coding', 35, { attempt: 1, elapsedMs: 0 }),
    ],
    { repairs: ['verifying'] },
  )
  const f = stageFlow([r])
  assert.deepEqual(
    f.edges.map((e) => e.measured),
    [0, 0, 1],
  )
  assert.deepEqual(
    f.edges.map((e) => [...e.reasons.keys()][0]),
    ['Codex startup failed', 'Review requested changes', 'Reason unavailable'],
  )
  assert.equal(f.stages[1].measured, 2)
})
const passed = [visit('testing', 5, { passed: true, recording: true }), visit('review', 15, { passed: true })]
test('distinguishes a verified candidate from a local delivery and a PR', () => {
  const pending = deliverySignals(session(passed))
  assert.equal(pending.verified, true)
  assert.equal(pending.delivered, false)
  const local = deliverySignals(session(passed, { stage: 'approved' }))
  assert.equal(local.delivered, true)
  assert.equal(local.pr, false)
  const pr = deliverySignals(session([], { stage: 'approved', pr: 12 }))
  assert.equal(pr.pr, true)
  assert.equal(pr.verified, false)
  assert.equal(pr.recording, null)
})
test('new revisions and unfinished reruns invalidate earlier results while discussions do not', () => {
  assert.equal(
    deliverySignals(session([...passed, visit('coding', 25, { discussion: true })])).verified,
    true,
  )
  for (const r of [
    session(passed, { repairs: ['verifying'] }),
    session([...passed, visit('coding', 25)]),
    session([...passed, visit('testing', 25, { elapsedMs: null })]),
  ]) {
    const result = deliverySignals(r)
    assert.equal(result.verified, false)
    assert.equal(result.recording, null)
    assert.equal(result.reviewed, false)
  }
  assert.equal(deliverySignals(session([{ ...passed[0], recording: false }, passed[1]])).verified, false)
  const blocked = deliverySignals(
    session([...passed, visit('review', 25, { issue: 'input', passed: false })]),
  )
  assert.equal(blocked.blocked, 'Input requested')
  assert.equal(blocked.verified, false)
})

test('elapsed clock excludes time after the saved stop and handles overlapping work once', () => {
  const r = session([visit('coding', 20), visit('testing', 25), visit('review', 50)], {
    created: 10,
    timing: { settled: 61, waitingSince: 61 },
  })
  assert.deepEqual(sessionClock(r), { elapsed: 51, active: 25, outside: 26 })
  assert.equal(sessionClock({ ...r, timing: null }), undefined)
  assert.equal(sessionClock({ ...r, turns: [visit('review', null)] }), undefined)
  assert.equal(sessionClock({ ...r, turns: [visit('review', 60)] }), undefined)
})
