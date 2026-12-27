import assert from 'node:assert/strict'
import test from 'node:test'
import { comparisonQuarters, compareRatings } from '../src/domains/people/growth/skills/comparison.ts'
import { skills } from '../src/domains/people/growth/skills/rubric.ts'

const history = ['2026-Q1', '2026-Q4', '2025-Q4'].map((quarter) => ({ quarter, ratings: {}, target: 3 }))

test('quarter comparison anchors to the selected assessment and skips missing quarters', () => {
  assert.deepEqual(comparisonQuarters(history, '2026-Q4'), { earlier: '2026-Q1', later: '2026-Q4' })
  assert.deepEqual(comparisonQuarters(history, '2026-Q1'), { earlier: '2025-Q4', later: '2026-Q1' })
  assert.deepEqual(comparisonQuarters(history, '2025-Q4'), { earlier: '2025-Q4', later: '2026-Q1' })
  assert.deepEqual(
    history.map((r) => r.quarter),
    ['2026-Q1', '2026-Q4', '2025-Q4'],
  )
})

test('a comparison needs two distinct saved quarters', () => {
  assert.equal(comparisonQuarters([], '2026-Q1'), undefined)
  assert.equal(comparisonQuarters([history[0]], '2026-Q1'), undefined)
  assert.equal(comparisonQuarters([history[0], history[0]], '2026-Q1'), undefined)
})

const earlier = {
  ...history[0],
  ratings: {
    delivery: { self: 3, manager: 2, note: 'First' },
    design: { self: 2, note: 'Self only' },
    impact: { manager: 4, note: 'Earlier only' },
  },
}
const later = {
  ...history[1],
  target: 4,
  ratings: {
    delivery: { self: 3, manager: 3, note: 'Later' },
    design: { manager: 4, note: 'Manager only' },
    technical: { self: 3, note: 'Later only' },
    quality: { manager: 2, note: 'Later only' },
  },
}
function row(id, perspective) {
  return compareRatings(earlier, later, perspective)[skills.findIndex((skill) => skill.id === id)]
}

test('uses one rating perspective on the absolute scale even if the target changes', () => {
  assert.deepEqual(row('delivery', 'manager'), { first: 2, second: 3, delta: 1 })
  assert.deepEqual(row('delivery', 'self'), { first: 3, second: 3, delta: 0 })
  const lower = { ...later, ratings: { delivery: { self: 2, note: 'Changed' } } }
  const rows = compareRatings(earlier, lower, 'self')
  assert.equal(rows[skills.findIndex((s) => s.id === 'delivery')].delta, -1)
})

test('partial ratings preserve gaps and never compare one perspective against the other', () => {
  assert.deepEqual(row('design', 'manager'), { first: undefined, second: 4, delta: undefined })
  assert.deepEqual(row('impact', 'manager'), { first: 4, second: undefined, delta: undefined })
  assert.deepEqual(row('ownership', 'self'), { first: undefined, second: undefined, delta: undefined })
  assert.equal(compareRatings(earlier, later, 'manager').filter((r) => r.delta !== undefined).length, 1)
})

test('paired radars start at the largest measured change and handle unpaired data', async () => {
  const { initialCompetency } = await import('../src/domains/people/growth/skills/ratingSummary.ts')
  assert.equal(initialCompetency([{ second: 5 }, { delta: 0 }, { delta: -2 }, { delta: 1 }]), 2)
  assert.equal(initialCompetency([{}, { second: 3 }, { first: 1 }]), 1)
  assert.equal(initialCompetency([{}, { first: 4 }, { delta: 0 }]), 2)
  assert.equal(initialCompetency([]), 0)
})
