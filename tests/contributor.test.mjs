import assert from 'node:assert/strict'
import test from 'node:test'
import { draftItem } from '../src/workspace.ts'
import { parseDay } from '../src/design-system/dates.ts'
import { contributorWork, standupDraft } from '../src/domains/workspace/contributor.ts'

const today = '2026-12-28'
const row = (kind, id, extra = {}) => ({ ...draftItem(kind), id, title: id, ...extra })
const ids = (rows) => rows.map((r) => r.id)
const project = row('project', 'release', { owner: 'lead' })
const task = (id, extra) => row('issue', id, { owner: 'dev', projectId: project.id, ...extra })

test('contributor progress includes unassigned work and uses the last seven local completion dates', () => {
  const done = (id, day) => task(id, { status: 'Completed', completedAt: +parseDay(day) })
  const empty = row('project', 'empty')
  const items = [
    project,
    task('open'),
    task('canceled', { status: 'Canceled' }),
    task('free', { owner: '' }),
    done('last', '2026-12-21'),
    done('first', '2026-12-22'),
    done('recent', today),
    done('future', '2026-12-29'),
    task('no timestamp', { status: 'Completed' }),
    empty,
    row('commitment', 'pending', { owner: 'dev' }),
    row('commitment', 'done', { status: 'Completed' }),
  ]
  const work = contributorWork(items, today)
  assert.deepEqual(ids(work.completed), ['recent', 'first'])
  assert.deepEqual(work.projects, [
    { project, done: 5, total: 7 },
    { project: empty, done: 0, total: 0 },
  ])
  assert.deepEqual(ids(work.commitments), ['pending'])
})

test('standup draws on dated outcomes and active work, keeping linked risks separate from claims of blockers', () => {
  const items = [
    project,
    task('shipped', { status: 'Completed', completedAt: +parseDay('2026-12-27') }),
    task('started', { status: 'In Progress' }),
    task('booked', { focusDate: today }),
    task('due', { target: today }),
    task('unplanned'),
    task('abandoned', { status: 'Canceled', target: today }),
    row('risk', 'review vendor', { projectId: project.id }),
    row('risk', 'unrelated', { projectId: 'other' }),
    row('risk', 'resolved', { status: 'Completed', projectId: project.id }),
  ]
  const { body } = standupDraft(contributorWork(items, today), today)
  for (const label of ['shipped', 'started', 'booked', 'due', 'review vendor'])
    assert.ok(body.includes(label))
  assert.doesNotMatch(body, /unplanned|abandoned|unrelated|resolved/)
})
