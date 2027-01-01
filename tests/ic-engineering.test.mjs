import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { contributorWork, standupDraft } from '../src/domains/workspace/contributor.ts'
import {
  taskChanges,
  engineeringIndex,
  ciStatus,
  resumeTasks,
  nextAction,
} from '../src/domains/workspace/engineering.ts'
import { sampleDelivery } from '../src/domains/workspace/sampleDelivery.ts'
import { contributorFlow, sampleEngineering } from '../src/domains/workspace/samplePulls.ts'

const today = '2026-12-28'
const now = +new Date(today + 'T09:40')
const [service, task, release, doc] = sampleDelivery(today, [])
const pulls = contributorFlow(now)
const sample = { repo: pulls[0].repo, engineering: sampleEngineering(now) }
const selection = { engineering: true, insights: true, flow: true, repos: [sample.repo] }
const index = (items, options = selection, flow = pulls) =>
  engineeringIndex(items, now, flow, [sample], [], options)

test('delivery trace matches scoped labels and distinguishes a merge, staging and production', () => {
  const staging = { ...release, id: 'stage', deployment: { ...release.deployment, environment: 'Staging' } }
  const future = { ...release, id: 'future', deployment: { ...release.deployment, at: now + 1 } }
  const rows = [service, task, release, staging, future]
  const [merged, open] = taskChanges(
    { ...task, labels: [...task.labels, '#470', 'SPAN-EXAMPLE/SEARCH#470'] },
    index(rows),
  )
  assert.deepEqual(
    merged.deployments.map((r) => r.id),
    [release.id, 'stage'],
  )
  assert.equal(ciStatus(open), 'Checks failed')
  assert.equal(ciStatus(merged), 'Checks passed')
  assert.deepEqual(open.deployments, [])
  const collision = { ...pulls[0], number: 471, sha: 'bc21ada'.padEnd(40, '1') }
  assert.equal(taskChanges(task, index(rows, selection, [...pulls, collision]))[0].deployments.length, 0)
  for (const opts of [{ engineering: false }, { repos: [] }, { flow: false }, { insights: false }])
    assert.equal(ciStatus(taskChanges(task, index(rows, { ...selection, ...opts }))[1]), 'Checks unknown')
  assert.equal(taskChanges(task, index([task, release]))[0].deployments.length, 0)
})

test('resume favors a saved next step, drops finished work and falls back to actionable checks', () => {
  const saved = { ...task, status: 'Planned' }
  const other = { ...task, id: 'other', checkpoint: undefined, updated: now }
  const done = { ...task, id: 'done', status: 'Completed' }
  assert.deepEqual(resumeTasks([other, done, saved]), [saved, other])
  assert.equal(nextAction(task, []), saved.checkpoint.note)
  assert.match(nextAction(other, taskChanges(other, index([task]))), /failing checks/)
})

test('Monday covers Friday and saved standups cut off earlier events even after a document edit', () => {
  const done = {
    ...draftItem('issue'),
    title: 'Friday outcome',
    completedAt: +new Date('2026-12-25T13:00'),
    status: 'Completed',
  }
  const hidden = { ...draftItem('growth'), title: 'Personal conversation' }
  const privateTask = { ...done, id: 'private', sourceId: hidden.id, title: 'Private notes' }
  const privateRelease = { ...release, id: 'hidden', sourceId: hidden.id, title: 'Confidential deployment' }
  const rows = [done, hidden, privateTask, privateRelease, service, task, release, doc]
  const work = contributorWork(rows, today)
  const first = standupDraft(work, today, now, index(rows))
  assert.equal(first.standupThrough, now)
  for (const s of [
    'Friday outcome',
    'Merged span-example/search#470',
    'Reviewed span-example/search#203',
    'Production · Deployed',
    'Checks failed',
  ])
    assert.ok(first.body.includes(s), s)
  assert.doesNotMatch(
    first.body,
    /Private notes|Personal conversation|Confidential deployment|Compare the failing|Reviewed span-example\/search#481/,
  )
  const marker = { ...draftItem('document'), ...first, updated: now + 20000, title: 'Renamed' }
  const later = { ...done, id: 'later', completedAt: now + 500, title: 'After standup' }
  const second = standupDraft(
    contributorWork([...rows, marker, later], today),
    today,
    now + 1000,
    index(rows),
  )
  assert.match(second.body, /After standup/)
  assert.doesNotMatch(second.body, /Friday outcome|Engineering activity/)
  assert.match(second.body, /Checks failed/)
})
