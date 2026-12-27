import test from 'node:test'
import assert from 'node:assert/strict'
import { skills, levels } from '../src/domains/people/growth/skills/rubric.ts'
import {
  assessmentError,
  availablePeriods,
  evidenceOptions,
  period,
  quarterKey,
  updateRating,
  withReview,
} from '../src/domains/people/growth/skills/assessment.ts'
import { exampleData } from '../src/domains/workspace/sample.ts'
import { exampleSkills } from '../src/domains/workspace/sampleSkills.ts'
import { radarShape, radarSector, radarPoint, sharedEdges } from '../src/design-system/radarGeometry.ts'

test('each skill has five expectations and both product impact and operations are covered', () => {
  assert.equal(new Set(skills.map((s) => s.id)).size, 10)
  assert.deepEqual(levels, ['Junior', 'Mid-level', 'Senior', 'Staff', 'Principal'])
  assert.ok(skills.every((s) => s.expectations.length === 5 && s.expectations.every(Boolean)))
  for (const id of ['impact', 'operations']) assert.ok(skills.some((s) => s.id === id))
})
test('quarters span years and editing a period preserves the other snapshot', () => {
  const day = '2027-01-01'
  const history = exampleSkills(day)
  assert.equal(quarterKey(day, -1), '2026-Q4')
  assert.equal(period(history[0].quarter), 'Q1 2027')
  assert.equal(availablePeriods(history, day)[0], '2026-Q3')
  const newReview = updateRating(history[1], 'quality', { manager: 2, note: 'Introduced regression tests' })
  const saved = withReview(history, newReview)
  assert.deepEqual(saved, [history[0], newReview])
  assert.equal(history[1].ratings.quality, undefined)
})
test('partial ratings require a target and evidence, clearing one perspective retains the other', () => {
  const empty = { quarter: '2026-Q3', target: 0, ratings: {} }
  assert.match(assessmentError(empty), /target/)
  let draft = updateRating({ ...empty, target: 2 }, 'design', { self: 4 })
  assert.match(assessmentError(draft), /example/)
  draft = updateRating(draft, 'design', { note: 'Tested the fallback.' })
  assert.equal(assessmentError(draft), '')
  draft = updateRating(draft, 'design', { manager: 3, self: undefined })
  assert.equal(assessmentError(draft), '')
  assert.equal(draft.ratings.design.manager, 3)
  draft = updateRating(draft, 'design', { manager: undefined })
  assert.ok(assessmentError(draft))
  assert.deepEqual(updateRating(draft, 'design', { note: '' }).ratings, {})
})
test('sample assessments are per person and evidence excludes unrelated 1:1s', () => {
  const { items } = exampleData()
  const leo = items.find((i) => i.id === 'leo')
  const maya = items.find((i) => i.id === 'maya')
  assert.equal(maya.skillReviews, undefined)
  assert.equal(Object.keys(leo.skillReviews[0].ratings).length, 10)
  assert.ok(leo.skillReviews.every((r) => !assessmentError(r)))
  assert.ok(evidenceOptions(items, maya).some((r) => r.id === 'one'))
  assert.ok(!evidenceOptions(items, leo).some((r) => r.id === 'one'))
  assert.ok(evidenceOptions(items, leo).some((r) => r.id === 'migrate'))
})
test('partial outlines break at every unknown score including the closing edge', () => {
  const missing = radarShape([3, undefined, 5, 2], 5)
  assert.equal(missing.points[1], undefined)
  assert.equal(missing.complete, false)
  assert.equal(missing.path.match(/L/g).length, 2)
  assert.equal(radarShape([undefined, 1, undefined], 5).path, '')
  assert.ok(radarShape([2, 4, 5, 1], 5).path.endsWith('Z'))
})

test('deleted and reassigned evidence is detached without mutating saved quarters', async () => {
  const { removeItem, withSavedRecord } = await import('../src/workspace.ts')
  const data = exampleData()
  const member = data.items.find((r) => r.id === 'leo')
  const design = member.skillReviews[0].ratings.design
  const unlinked = removeItem(data, 'migrate').items.find((r) => r.id === 'leo')
  assert.equal(unlinked.skillReviews[0].ratings.design.record, undefined)
  assert.equal(unlinked.skillReviews[0].ratings.design.note, design.note)
  assert.equal(design.record, 'migrate')
  const note = data.items.find((r) => r.id === 'one')
  const maya = data.items.find((r) => r.id === 'maya')
  maya.skillReviews = [{ quarter: '2026-Q1', target: 3, ratings: { design: { ...design, record: note.id } } }]
  const changed = withSavedRecord(data, { ...note, people: ['leo'] })
  assert.equal(changed.items.find((r) => r.id === 'maya').skillReviews[0].ratings.design.record, undefined)
  assert.equal(maya.skillReviews[0].ratings.design.record, note.id)
})

test('each radar hit area spans halfway to both neighboring axes, including gaps', () => {
  const count = skills.length
  for (let i = 0; i < count; i++) {
    const before = radarPoint(i - 0.5, count, 118)
    const after = radarPoint(i + 0.5, count, 118)
    const path = radarSector(i, count)
    assert.ok(path.includes('L' + before.x + ',' + before.y + 'A'))
    assert.ok(path.includes(after.x + ',' + after.y + 'L'))
    assert.ok(path.includes('A14,14 0 0 0 '))
    assert.ok(!path.includes('M186,134'))
  }
})

test('coincident radar edges stay visible without bridging gaps or mixing different layers', () => {
  const points = (values) => radarShape(values, 5).points
  const outline = points([3, 3, 4, 4])
  assert.equal(sharedEdges(outline, [points([3, 1, 2, 4])]).match(/L/g).length, 1)
  assert.equal(sharedEdges(outline, [outline]).match(/L/g).length, 4)
  assert.equal(sharedEdges(outline, [points([3, undefined, 4, undefined]), points([1, 3, 1, 4])]), '')
  assert.equal(sharedEdges(points([undefined, 3, undefined, 4]), [outline]), '')
})
