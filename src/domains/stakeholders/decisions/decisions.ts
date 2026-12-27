import type { RecordItem } from '../../../workspace.ts'
import { pendingReview } from '../domain.ts'

export const layouts = ['List', 'Board', 'Decision log'] as const
export type Layout = (typeof layouts)[number]
const labels = {
  all: 'All',
  open: 'Open',
  overdue: 'Overdue',
  dueToday: 'Due today',
  withoutOwner: 'Unassigned',
}
export type Scope = keyof typeof labels
export const initial = { query: '', owner: '', project: '', status: '' }
export type Filters = typeof initial

export function decisionIndex(items: RecordItem[], today: string) {
  const records = new Map(items.map((item) => [item.id, item]))
  const decisions = items.filter((item) => item.kind === 'decision')
  const byDeadline = (a: RecordItem, b: RecordItem) =>
    (a.target || '~').localeCompare(b.target || '~') || b.updated - a.updated
  const { open } = pendingReview(decisions, today)
  const closed = decisions.filter((d) => d.status === 'Completed' || d.status === 'Canceled')
  const ordered = [...open, ...closed.sort((a, b) => b.updated - a.updated)]
  const tasks = new Map<string, RecordItem[]>()
  for (const task of items) {
    if (task.kind !== 'issue' || !task.sourceId) continue
    const linked = tasks.get(task.sourceId) ?? []
    linked.push(task)
    tasks.set(task.sourceId, linked)
  }
  const details = new Map(
    decisions.map((item) => {
      const owner = records.get(item.owner ?? '')
      const project = records.get(item.projectId)
      const people = (item.people ?? []).flatMap((id) => records.get(id) ?? [])
      const followUps = (tasks.get(item.id) ?? []).sort(byDeadline)
      const search = [
        item.title,
        item.body,
        item.rationale,
        item.category,
        ...(item.labels ?? []),
        owner?.title,
        project?.title,
        ...people.map((p) => p.title),
        ...followUps.map((task) => task.title),
        records.get(item.sourceId ?? '')?.title,
        records.get(item.objectiveId ?? '')?.title,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return [item.id, { owner, project, people, followUps, search }]
    }),
  )
  return { ordered, details }
}
export type DecisionIndex = ReturnType<typeof decisionIndex>

export function decisionMatches({ ordered, details }: DecisionIndex, filters: Filters, log: boolean) {
  const query = filters.query.trim().toLowerCase()
  const source = log ? decisionLog(ordered) : ordered
  const matches = source.filter((item) => {
    const row = details.get(item.id)!
    return (
      (!filters.owner || (row.owner?.id ?? '-') === filters.owner) &&
      (!filters.project || (row.project?.id ?? '-') === filters.project) &&
      (log || !filters.status || item.status === filters.status) &&
      row.search.includes(query)
    )
  })
  return { source, matches }
}

export function decisionQueue(rows: RecordItem[], today: string, scope: Scope) {
  return scope === 'all' ? rows : pendingReview(rows, today)[scope]
}

export function decisionTabs(rows: RecordItem[], today: string) {
  const groups = { all: rows, ...pendingReview(rows, today) }
  return (Object.keys(labels) as Scope[]).map((key) => ({
    key,
    label: labels[key],
    count: groups[key].length,
  }))
}

export function decisionLog(rows: RecordItem[]) {
  return rows
    .filter((item) => item.status === 'Completed')
    .sort((a, b) => (b.completedAt || b.updated) - (a.completedAt || a.updated))
}

export function recordOutcome(item: RecordItem, text: string): RecordItem {
  if (!text.trim()) throw Error('Enter the outcome and rationale.')
  return { ...item, status: 'Completed', rationale: text.trim() }
}
export type DecisionDetail = NonNullable<ReturnType<DecisionIndex['details']['get']>>
