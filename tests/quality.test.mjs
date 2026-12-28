import test from 'node:test'
import assert from 'node:assert/strict'
import { overviewData } from '../src/domains/insights/overviewData.ts'
import { insightView } from '../src/domains/insights/view.ts'
import { qualityCost } from '../src/domains/insights/qualityCost.ts'
import {
  classificationRequest,
  readSuggestions,
  applyCategory,
} from '../src/domains/insights/classification.ts'

const today = '2026-12-27'
const range = insightView('insights', '', today)
const at = +new Date(today + 'T09:00')
const task = (id, labels = [], fields = {}) => ({
  id,
  title: id,
  kind: 'issue',
  status: 'Completed',
  labels,
  completedAt: at,
  updated: at,
  body: 'Private body',
  ...fields,
})

test('classify only tasks without a recognized category, keeping unrelated labels and private data out of prompts', () => {
  const rows = [
    task('bug', ['Bug']),
    task('conflict', ['Feature', 'Bug']),
    task('follow', [], { sourceId: 'incident' }),
    task('incident', [], { kind: 'incident' }),
    task('legacy', ['Backend'], { title: 'Add a counter' }),
    task('h', [], { kind: 'growth' }),
    task('secret', [], { sourceId: 'h' }),
  ]
  const { allocation } = overviewData(rows, range, today)
  assert.deepEqual(
    allocation.candidates.map((r) => r.id),
    ['legacy'],
  )
  const request = classificationRequest(allocation.candidates)
  assert.deepEqual(request.context.tasks, [{ index: 1, title: 'Add a counter' }])
  assert.doesNotMatch(JSON.stringify(request), /Private body|secret|legacy|Backend/)
  assert.deepEqual(applyCategory(rows[4], 'Feature').labels, ['Backend', 'Feature'])
  assert.throws(() => applyCategory(rows[0], 'Maintenance'))
  assert.throws(() => applyCategory(rows[4], 'unknown'))
})

test('only complete, uniquely indexed responses using allowed labels can be applied', () => {
  const a = { index: 1, label: 'Bug' },
    b = { index: 2, label: 'Unclassified' }
  assert.deepEqual(readSuggestions(JSON.stringify([b, a]), 2), ['Bug', 'Unclassified'])
  for (const invalid of [
    [a],
    [a, a],
    [a, { ...b, index: 3 }],
    [a, { ...b, label: 'Urgent' }],
    [a, { ...b, title: 'modified' }],
  ]) {
    assert.throws(() => readSuggestions(JSON.stringify(invalid), 2))
  }
  assert.throws(() => readSuggestions('No answer', 1))
})

test('quality cost separates task share, production rework, rollback and incident duration', () => {
  const event = { at, environment: 'Production', serviceId: 'svc' }
  const deploy = (id, outcome, fields = {}) => ({
    kind: 'deployment',
    id,
    deployment: { ...event, outcome, ...fields },
  })
  const incident = (id, fields = {}) => ({ kind: 'incident', id, incident: { ...event, ...fields } })
  const rows = [
    task('bug', ['Bug']),
    task('feature', ['Feature']),
    task('unknown'),
    task('incident-task', [], { sourceId: 'i' }),
    deploy('a', 'Rolled back'),
    deploy('b', 'Deployed', { fixes: 'i' }),
    deploy('c', 'Pipeline failed'),
    deploy('d', 'Rolled back', { environment: 'Staging' }),
    incident('i', { causedBy: 'a', resolvedAt: at + 600000 }),
    incident('open'),
    incident('test', { environment: 'Staging' }),
  ]
  const data = overviewData(rows, range, today)
  const quality = qualityCost(rows, range, data.allocation, at + 600000)
  assert.equal(quality.current.repairShare, 50)
  assert.equal(quality.current.unclassified, 1)
  assert.deepEqual(
    quality.current.rework.map((r) => r.id),
    ['b'],
  )
  assert.deepEqual(
    quality.current.rollbacks.map((r) => r.id),
    ['a'],
  )
  assert.equal(quality.current.deployments, 2)
  assert.equal(quality.current.incidents.length, 2)
  assert.equal(quality.current.elapsed, 600000)
  assert.equal(quality.current.open, 1)
  assert.equal(quality.previous.elapsed, undefined)
  assert.equal(quality.previous.repairShare, undefined)
})
