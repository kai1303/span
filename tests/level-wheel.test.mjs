import test from 'node:test'
import assert from 'node:assert/strict'
import { ratingSummary } from '../src/domains/people/growth/skills/ratingSummary.ts'
import { wheelPoint, wheelRadius, wheelArc } from '../src/design-system/wheelGeometry.ts'
import { exampleSkills } from '../src/domains/workspace/sampleSkills.ts'

const [current, earlier] = exampleSkills('2026-12-26')
test('the wheel accounts for all ten competencies against one consistent target', () => {
  const { groups, summary } = ratingSummary(current)
  assert.deepEqual(summary, { value: '3/10', caption: 'at target' })
  assert.deepEqual(
    groups.map((g) => [g.title, g.indices.length]),
    [
      ['At target', 3],
      ['One level below', 6],
      ['Two levels below', 1],
    ],
  )
  assert.equal(new Set(groups.flatMap((g) => g.indices)).size, 10)
})
test('self-only scores stay unrated for target progress and ratings above the goal count as met', () => {
  const review = {
    target: 3,
    ratings: {
      technical: { self: 4 },
      design: { manager: 5 },
      delivery: { manager: 3 },
      impact: { manager: 1 },
    },
  }
  const { summary, groups } = ratingSummary(review)
  assert.deepEqual(summary, { value: '2/3', caption: 'met target' })
  assert.equal(groups.at(-1).indices.length, 7)
  assert.equal(groups[0].title, 'Above target')
  assert.equal(ratingSummary({ ...review, ratings: { technical: { self: 4 } } }).summary.value, '—')
})
test('quarter summary counts only paired ratings from the chosen perspective', () => {
  const manager = ratingSummary(current, earlier, 'manager')
  assert.equal(manager.rated, 4)
  assert.equal(manager.summary.value, '1/4')
  assert.equal(manager.groups.at(-1).indices.length, 6)
  assert.equal(manager.groups.at(-1).title, 'No rating in Q3 2026')
  const self = ratingSummary(current, earlier, 'self')
  assert.equal(self.rows.find((_, i) => manager.rows[i].delta === 1).delta, 0)
  const empty = ratingSummary(current, { ...earlier, ratings: {} })
  assert.equal(empty.summary.value, '—')
  assert.equal(empty.groups.length, 1)
})
test('markers share the same five ring centers as the cells, starting from twelve o’clock', () => {
  for (let level = 1; level <= 5; level++) {
    const radius = wheelRadius(level)
    assert.equal(radius, 51 + 19 * (level - 1))
    assert.deepEqual(wheelPoint(0, 10, radius), { x: 0, y: -radius })
    for (let i = 0; i < 10; i++) {
      const { x, y } = wheelPoint(i, 10, radius)
      assert.ok(Math.abs(Math.hypot(x, y) - radius) < 1e-6)
      assert.ok(wheelArc(i, 10, radius, 6).includes('A' + radius + ',' + radius))
    }
  }
})
