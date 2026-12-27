import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { filterReviews, rankedReviews } from '../src/domains/delivery/reviewFilters.ts'

const today = '2026-12-26'
const project = (title) => ({ ...draftItem('project'), id: title, title, status: 'In Progress' })
const lead = { ...draftItem('person'), id: 'leo', title: 'Leo Tran' }
const payment = { ...project('Payment'), owner: lead.id }
const platform = project('Platform')
const blocker = { ...draftItem('risk', false, payment.id), category: 'Dependency', health: 'Critical' }
const items = [platform, payment, blocker, lead]
const reviews = rankedReviews([platform, payment], items, today)

test('a blocked review returns one of two projects, with consistent review and health counts', () => {
  const result = filterReviews(reviews, items, '', '', '', 'blocked')
  assert.deepEqual(
    result.visible.map((r) => r.project.id),
    [payment.id],
  )
  assert.deepEqual(
    result.tabs.map((t) => t.count),
    [2, 1, 1, 2],
  )
  assert.deepEqual(
    result.levels.map((l) => l.count),
    [0, 0, 1],
  )
  assert.equal(result.tabs.find((t) => t.key === 'blocked').count, result.visible.length)
})

test('review counts combine lead search, status and calculated health', () => {
  const result = filterReviews(reviews, items, 'LEO', 'In Progress', 'Off track', 'attention')
  assert.deepEqual(
    result.visible.map((r) => r.project.id),
    [payment.id],
  )
  assert.deepEqual(
    result.tabs.map((t) => t.count),
    [1, 1, 1, 1],
  )
  assert.equal(filterReviews(reviews, items, 'Platform', '', '', 'blocked').visible.length, 0)
  assert.equal(filterReviews(reviews, items, '', 'Completed', '', 'all').visible.length, 0)
  assert.equal(filterReviews(reviews, items, '', '', 'On track', 'blocked').visible.length, 0)
  assert.deepEqual(
    filterReviews(reviews, items, '', '', '', 'all').visible.map((r) => r.project.id),
    [payment.id, platform.id],
  )
})

test('closed work sorts after active projects and is excluded from active health totals', () => {
  const done = { ...project('Done'), status: 'Completed' }
  const atRisk = { ...project('Release'), health: 'At risk' }
  const rows = rankedReviews([done, platform, atRisk, payment], items, today)
  const result = filterReviews(rows, items, '', '', '', 'all')
  assert.deepEqual(
    result.visible.map((r) => r.project.id),
    [payment.id, atRisk.id, platform.id, done.id],
  )
  assert.deepEqual(
    result.levels.map((l) => l.count),
    [1, 1, 1],
  )
  assert.deepEqual(
    filterReviews(rows, items, '', '', 'On track', 'all').visible.map((r) => r.project.id),
    [platform.id],
  )
})
