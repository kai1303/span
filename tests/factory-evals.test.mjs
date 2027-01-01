import test from 'node:test'
import assert from 'node:assert/strict'
import { promptVersion, scoreFactoryRun } from './factory-evals.mjs'

const expected = { name: 'Reuse existing implementation', stage: 'review', files: ['export.ts'] }
const turn = (role, threadTokens) => ({
  role,
  promptVersion,
  threadTokens,
  activity: [],
  output: 'Sensitive fixture text',
  elapsedMs: 12,
})
const candidate = {
  stage: 'review',
  patch: 'diff --git a/export.ts b/export.ts',
  turns: [turn('coding', 100), turn('testing', 80), turn('review', 70)],
}

test('factory eval rejects an unexpected approval, extra files and unnecessary repairs', () => {
  const score = scoreFactoryRun(
    {
      ...candidate,
      stage: 'approved',
      branch: 'span/fixture',
      repairs: [{ from: 'verifying' }],
      patch: candidate.patch + '\ndiff --git "a/unexpected" "b/unexpected"',
    },
    expected,
  )
  assert.deepEqual(score.failed, ['outcome', 'approval', 'scope', 'repairPath'])
  assert.equal(score.unexpectedRepairs, 1)
  assert.doesNotMatch(JSON.stringify(score), /Sensitive|export\.ts|span\/fixture/)
})

test('factory eval counts a resumed Coding thread once and distinguishes missing usage from zero', () => {
  const turns = [turn('coding', 20), ...candidate.turns]
  const score = scoreFactoryRun({ ...candidate, turns }, expected)
  assert.deepEqual(score.failed, [])
  assert.equal(score.tokens, 250)
  assert.equal(score.activeMs, 48)
  turns.at(-1).threadTokens = undefined
  turns.at(-1).promptVersion = undefined
  const legacy = scoreFactoryRun({ ...candidate, turns }, expected)
  assert.equal(legacy.tokens, null)
  assert.deepEqual(legacy.failed, ['version'])
})

test('usage counts distinct repair threads and the latest cumulative Testing total', () => {
  const turns = [
    { ...turn('coding', 20), threadId: 'initial' },
    { ...turn('testing', 10), threadId: 'tests' },
    { ...turn('testing', 50), threadId: 'tests' },
    { ...turn('coding', 30), threadId: 'repair' },
  ]
  assert.equal(scoreFactoryRun({ ...candidate, turns }, expected).tokens, 100)
})

test('Factory evaluation shares the run history receipt totals across automated checks and replays', () => {
  const turns = [turn('coding', 120), { ...turn('testing'), automated: true }, turn('review', 80)]
  const coding = { role: 'coding', visit: 0, thread: 'one', turn: 'first', tokens: 120 }
  const review = { role: 'review', visit: 2, thread: 'two', turn: 'second', tokens: 80 }
  const score = (usage) => scoreFactoryRun({ ...candidate, turns, usage }, expected).tokens
  assert.equal(score([coding, coding, review]), 200)
  assert.equal(score([coding]), null)
  assert.equal(score([coding, { ...review, complete: false }]), null)
})
