import type { RecordItem } from '../../../workspace.ts'
import { dateKey } from '../../../design-system/dates.ts'
import { growthType } from '../domain.ts'
import { memberSnapshot } from '../snapshot.ts'
import { assignedWork } from '../roster.ts'
import { goalState } from '../growth/goals.ts'
import { entryDate, evidenceFor } from '../growth/queries.ts'
import { collaborations, inRange, githubDay, range, type Pull, type Range } from './contributions.ts'

export type Evidence = {
  key: string
  title: string
  fact: string
  day: string
  record?: RecordItem
  pr?: Pull
}
export function recordSource(record: RecordItem, fact: string, day = ''): Evidence {
  return { key: 'record:' + record.id, title: record.title, fact, day, record }
}
export function pullSource(pr: Pull, at = pr.merged, review = false): Evidence {
  return {
    key: [review ? 'review' : 'merge', pr.repo, pr.number].join(':'),
    title: pr.title,
    fact: review ? 'Reviewed PR' : 'Authored merged PR',
    day: githubDay(at),
    pr,
  }
}
export const prUrl = (pr: Pull) => 'https://github.com/' + pr.repo + '/pull/' + pr.number
const completed = (r: RecordItem) => (r.completedAt ? dateKey(new Date(r.completedAt)) : '')
function activity(items: RecordItem[], person: RecordItem, pulls: Pull[], period: Range) {
  const done = items
    .filter((r) => assignedWork(r, person.id) && r.status === 'Completed' && inRange(completed(r), period))
    .sort((a, b) => b.completedAt! - a.completedAt!)
    .map((r) => recordSource(r, r.kind === 'issue' ? 'Completed task' : 'Completed commitment', completed(r)))
  const incidents = new Set(items.filter((r) => r.kind === 'incident').map((r) => r.id))
  const merged = pulls
    .filter((pr) => pr.author.id === person.githubId && inRange(githubDay(pr.merged), period))
    .map((pr) => pullSource(pr))
  const reviews = collaborations(pulls, period)
    .filter((row) => row.user.id === person.githubId)
    .map(({ pr, at }) => pullSource(pr, at, true))
  const feedback = items
    .filter(
      (r) =>
        r.kind === 'growth' &&
        r.people?.length === 1 &&
        r.people[0] === person.id &&
        r.status !== 'Canceled' &&
        growthType(r) !== 'Performance review' &&
        inRange(entryDate(r), period),
    )
    .map((r) => recordSource(r, growthType(r) + ' · ' + r.status, entryDate(r)))
  return [
    { label: 'Tasks completed', rows: done.filter((r) => r.record?.kind === 'issue') },
    { label: 'Commitments completed', rows: done.filter((r) => r.record?.kind === 'commitment') },
    {
      label: 'Incident follow-ups completed',
      rows: done.filter((r) => incidents.has(r.record?.sourceId ?? '')),
    },
    { label: 'PRs merged', rows: merged, github: true },
    { label: 'PRs reviewed', rows: reviews, github: true },
    {
      label: 'Authors supported',
      rows: reviews,
      count: new Set(reviews.map((r) => r.pr!.author.id)).size,
      github: true,
    },
    { label: 'Growth & feedback entries', rows: feedback },
  ]
}
export function memberInsights(
  items: RecordItem[],
  person: RecordItem,
  pulls: Pull[],
  now: Date,
  days: number,
) {
  const today = dateKey(now)
  const current = range(today, days),
    previous = range(today, days, true)
  const before = activity(items, person, pulls, previous)
  const metrics = activity(items, person, pulls, current).map((group, i) => ({
    ...group,
    previous: before[i],
  }))
  const { next, work, activeGoals, owned, responsibilities, followUps } = memberSnapshot(person, items, now)
  const overdue = work.filter((r) => r.target && r.target < today)
  const services = items.filter(
    (r) => r.kind === 'service' && r.owner === person.id && !['Canceled', 'Completed'].includes(r.status),
  )
  const groups = [
    {
      label: 'Open commitments',
      rows: work
        .filter((r) => r.kind === 'commitment')
        .map((r) => recordSource(r, 'Open commitment', r.target)),
    },
    {
      label: 'Active work',
      rows: work.map((r) =>
        recordSource(r, 'Open ' + (r.kind === 'issue' ? 'task' : 'commitment'), r.target),
      ),
    },
    {
      label: 'Open 1:1 actions',
      rows: followUps
        .filter((r) => assignedWork(r, person.id))
        .map((r) => recordSource(r, 'Open meeting follow-up', r.target)),
    },
    {
      label: 'Overdue',
      rows: overdue.map((r) =>
        recordSource(r, r.kind === 'commitment' ? 'Overdue commitment' : 'Overdue task', r.target),
      ),
    },
    {
      label: 'Overdue commitments',
      rows: overdue
        .filter((r) => r.kind === 'commitment')
        .map((r) => recordSource(r, 'Overdue commitment', r.target)),
    },
    { label: 'Services owned', rows: services.map((r) => recordSource(r, 'Service owner')) },
    { label: 'Projects led', rows: owned.map((r) => recordSource(r, 'Project lead', r.target)) },
    {
      label: 'Responsibilities',
      rows: responsibilities.map((r) => recordSource(r, 'Delegated responsibility', r.target)),
    },
    {
      label: 'Growth goals',
      rows: activeGoals.map((r) => {
        const { percent } = goalState(r)
        return recordSource(r, 'Active goal' + (percent == null ? '' : ' · ' + percent + '%'), r.target)
      }),
    },
  ]
  const sources = new Map<string, Evidence>()
  // Prefer the most specific current state for a record that appears in multiple groups.
  for (const g of [...metrics, ...groups]) for (const source of g.rows) sources.set(source.key, source)
  // Previous conversations and unstructured notes are offered by title only.
  for (const r of evidenceFor(items, { ...person, people: [person.id] })) {
    if (!['meeting', 'growth'].includes(r.kind) || !inRange(entryDate(r), current)) continue
    const source = recordSource(r, r.kind === 'meeting' ? '1:1 · ' + r.status : growthType(r), entryDate(r))
    if (!sources.has(source.key)) sources.set(source.key, source)
  }
  return { current, previous, metrics, groups, next, sources: [...sources.values()] }
}
export type Insights = ReturnType<typeof memberInsights>
