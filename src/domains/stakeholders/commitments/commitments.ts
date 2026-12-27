import type { RecordItem } from '../../../workspace.ts'
import { pendingReview } from '../domain.ts'

export const layouts = ['List', 'Board', 'Calendar'] as const
export type Layout = (typeof layouts)[number]
export const levels = ['Unassessed', 'On track', 'At risk', 'Blocked'] as const
export type Confidence = (typeof levels)[number]
export const initial = { query: '', owner: '', stakeholder: '', project: '', status: '' }
export type Filters = typeof initial
const labels = {
  all: 'All',
  open: 'Open',
  overdue: 'Overdue',
  dueToday: 'Due today',
  risk: 'At risk',
  withoutOwner: 'Unassigned',
}
export type Scope = keyof typeof labels

export const isOpen = (item: RecordItem) => !['Completed', 'Canceled'].includes(item.status)
export const confidence = (item: RecordItem) => levels.find((level) => level === item.health) ?? 'Unassessed'
export function rate(item: RecordItem, level: Confidence): RecordItem {
  return { ...item, health: level === 'Unassessed' ? undefined : level }
}

export function commitmentIndex(items: RecordItem[], today: string) {
  const all = items.filter((r) => r.kind === 'commitment')
  const { open } = pendingReview(all, today)
  const rows = [...open, ...all.filter((r) => !isOpen(r)).sort((a, b) => b.updated - a.updated)]
  const records = new Map(items.map((r) => [r.id, r]))
  const tasks = new Map<string, RecordItem[]>()
  for (const item of items) {
    if (item.kind !== 'issue' || !item.sourceId) continue
    const group = tasks.get(item.sourceId) ?? []
    group.push(item)
    tasks.set(item.sourceId, group)
  }
  const details = new Map(
    rows.map((item) => {
      const owner = records.get(item.owner ?? '')
      const project = records.get(item.projectId)
      const people = [...new Set(item.people)].flatMap((id) => records.get(id) ?? [])
      const stakeholders = people.filter((r) => r.kind === 'stakeholder')
      const participants = people.filter((r) => r.kind === 'person')
      const followUps = tasks.get(item.id) ?? []
      const search = [
        item.title,
        item.body,
        item.category,
        item.status,
        confidence(item),
        owner?.title ?? 'Unassigned',
        project?.title,
        ...people.map((r) => r.title),
        ...(item.labels ?? []),
        ...followUps.map((r) => r.title),
        records.get(item.sourceId ?? '')?.title,
        records.get(item.objectiveId ?? '')?.title,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return [item.id, { owner, project, stakeholders, participants, followUps, search }]
    }),
  )
  return { rows, details }
}
export type CommitmentIndex = ReturnType<typeof commitmentIndex>
export type Detail = NonNullable<ReturnType<CommitmentIndex['details']['get']>>

export function matches({ rows, details }: CommitmentIndex, filters: Filters) {
  const query = filters.query.trim().toLowerCase()
  return rows.filter((item) => {
    const row = details.get(item.id)!
    return (
      (!filters.owner || (row.owner?.id ?? '-') === filters.owner) &&
      (!filters.project || (row.project?.id ?? '-') === filters.project) &&
      (!filters.status || item.status === filters.status) &&
      (!filters.stakeholder ||
        (filters.stakeholder === '-'
          ? !row.stakeholders.length
          : row.stakeholders.some((r) => r.id === filters.stakeholder))) &&
      row.search.includes(query)
    )
  })
}

export function queues(rows: RecordItem[], today: string) {
  const review = pendingReview(rows, today)
  const risk = review.open.filter((item) => item.health === 'At risk' || item.health === 'Blocked')
  return { all: rows, ...review, risk }
}
export function tabsFor(rows: RecordItem[], today: string) {
  const groups = queues(rows, today)
  return (Object.keys(labels) as Scope[]).map((key) => ({
    key,
    label: labels[key],
    count: groups[key].length,
  }))
}
export function overdueDays(item: RecordItem, today: string) {
  if (!isOpen(item) || !item.target || item.target >= today) return 0
  return (Date.parse(today) - Date.parse(item.target)) / 86400000
}
export function lanes(rows: RecordItem[]) {
  const groups = levels.map((level) => ({
    level,
    items: rows.filter((item) => isOpen(item) && confidence(item) === level),
  }))
  return { groups, closed: rows.filter((item) => !isOpen(item)) }
}
