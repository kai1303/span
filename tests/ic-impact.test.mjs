import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem } from '../src/workspace.ts'
import { contributorRoute } from '../src/shell/contributorNavigation.ts'
import { draftAssessment, newEntry, suggestions } from '../src/domains/workspace/impact/model.ts'
import { focusWeek, focusTotals } from '../src/domains/workspace/impact/focus.ts'
import { sampleDelivery } from '../src/domains/workspace/sampleDelivery.ts'
import { contributorFlow, sampleEngineering } from '../src/domains/workspace/samplePulls.ts'
import { engineeringIndex } from '../src/domains/workspace/engineering.ts'

const today = '2026-12-28'
const now = +new Date(today + 'T09:40')
test('impact only suggests evidenced activity and excludes private descendants and future events', () => {
  const pulls = contributorFlow(now)
  const repo = pulls[0].repo
  const [service, task, release] = sampleDelivery(today, [])
  const done = { ...task, status: 'Completed', completedAt: now }
  const hidden = { ...draftItem('growth'), title: 'Secret' }
  const incident = { ...draftItem('incident'), incident: { resolvedAt: now - 1 } }
  const items = [
    service,
    done,
    release,
    incident,
    hidden,
    { ...done, id: 'child', sourceId: hidden.id },
    { ...done, id: 'later', completedAt: now + 1 },
    { ...incident, id: 'open', incident: {} },
  ]
  const index = engineeringIndex(items, now, pulls, [{ repo, engineering: sampleEngineering(now) }], [], {
    flow: true,
    engineering: true,
    insights: true,
    repos: [repo],
  })
  const list = suggestions(items, index, now, true)
  assert.deepEqual(list.map((r) => r.source.split(':')[0]).sort(), [
    'incident',
    'merge',
    'release',
    'review',
    'task',
  ])
  assert.ok(list.some((s) => s.source.startsWith('review:span-example/search#203:')))
  assert.ok(!list.some((s) => s.href?.startsWith('https')))
  assert.equal(suggestions(items, new Map(), now, false).length, 2)
  assert.equal(contributorRoute('#/impact?view=growth').page.impactView, 'growth')
})
test('self-assessment includes only selected outcomes in range and excludes feedback', () => {
  const goal = {
    id: 'goal',
    title: 'SQL performance',
    stage: 'Demonstrated',
    feedback: 'sensitive',
    note: 'private expectation',
  }
  const entry = { ...newEntry(today, undefined, 'goal'), title: 'Tuning', note: 'Reduced p95' }
  const draft = draftAssessment(
    today,
    today,
    [entry, { ...entry, date: '2026-12-27', title: 'Older' }],
    [goal],
  )
  assert.match(draft.note, /SQL performance/)
  assert.match(draft.note, /Reduced p95/)
  assert.doesNotMatch(draft.note, /sensitive|private expectation|Older/)
})
test('focus merges overlaps, clips boundaries, measures short gaps and distinguishes missing from zero', () => {
  const event = (time, durationMinutes) => ({ date: today, time, durationMinutes })
  const external = [
    event('08:30', 60),
    event('09:15', 30),
    event('10:00', 60),
    event('16:50', 90),
    { ...event('11:15', 120), busy: false },
    { ...event('00:00', 1440), allDay: true },
  ]
  const task = { ...draftItem('issue'), focusDate: today, focusTime: '12:00', minutes: 60 }
  const days = focusWeek([task], external, [], today)
  const day = days.at(-1)
  assert.equal(day.meeting, 115)
  assert.equal(day.short, 15)
  assert.equal(day.longest, 350)
  assert.equal(day.planned, 60)
  assert.equal(focusTotals(days).count, 0)
  const log = { date: today, planned: 75, actual: 0, interruptions: 3 }
  const logged = focusWeek([], external, [log], today)
  assert.deepEqual(focusTotals(logged), {
    planned: 75,
    count: 1,
    actual: 0,
    interruptions: 3,
    meeting: 115,
    short: 15,
  })
})
