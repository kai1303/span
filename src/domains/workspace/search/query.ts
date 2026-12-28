import { hasWorkflow } from '../../../collections/filters.ts'
import { buildEngine, type Entry, type Match } from './engine.ts'
import { stages, type RecordItem } from '../../../workspace.ts'

export const scopes = ['All', 'Tasks', 'Projects', 'Documents'] as const
export type Scope = (typeof scopes)[number]
export const fields = { person: 'Person', project: 'Project', status: 'Status', label: 'Label' }
export type Field = keyof typeof fields
export const defaults = { person: '', project: '', status: '', label: '' }
export type Filters = typeof defaults
export type Choice = { field: Field; value: string; label: string }

function scope(row: RecordItem) {
  if (row.kind === 'issue') return 'Tasks'
  if (row.kind === 'project') return 'Projects'
  if (row.kind === 'document' || row.kind === 'link') return 'Documents'
}

export function searchIndex(records: RecordItem[]) {
  const { byId, search } = buildEngine(records)
  const choices: Choice[] = []
  const labels = new Set<string>()
  for (const row of byId.values()) {
    if (row.kind === 'person' || row.kind === 'stakeholder' || row.kind === 'project')
      choices.push({ field: row.kind === 'project' ? 'project' : 'person', label: row.title, value: row.id })
    for (const value of row.labels ?? []) labels.add(value)
  }
  choices.sort((a, b) => a.label.localeCompare(b.label))
  for (const value of stages) choices.push({ field: 'status', label: value, value })
  for (const value of [...labels].sort()) choices.push({ field: 'label', label: value, value })
  return { search, choices, byId }
}

export type Index = ReturnType<typeof searchIndex>
const priority = { Planned: 0, 'In Progress': 0, Backlog: 1, Completed: 2, Canceled: 3 }

export function results(
  index: Index,
  query: string,
  filters: Filters,
  tab: Scope,
  newest = false,
  matches?: Match[],
  related = false,
) {
  const counts = { All: 0, Tasks: 0, Projects: 0, Documents: 0 }
  const hits = []
  for (const hit of index.search(query, matches)) {
    const { row, people } = hit.entry
    if (filters.person && !people.includes(filters.person)) continue
    if (filters.project && row.projectId !== filters.project && row.id !== filters.project) continue
    if (filters.status && (!hasWorkflow(row.kind) || row.status !== filters.status)) continue
    if (filters.label && !row.labels?.includes(filters.label)) continue
    counts.All++
    const group = scope(row)
    if (group) counts[group]++
    if (tab === 'All' || tab === group)
      hits.push({ ...hit, stage: hasWorkflow(row.kind) ? priority[row.status] : 0 })
  }
  hits.sort(
    (a, b) =>
      (newest ? 0 : a.rank - b.rank || (related ? 0 : a.stage - b.stage) || b.score - a.score) ||
      b.entry.row.updated - a.entry.row.updated ||
      a.entry.title.localeCompare(b.entry.title),
  )
  return { counts, hits }
}

export function excerpt({ content, title }: Entry, terms: string[]) {
  for (const word of terms) {
    if (title.includes(word)) continue
    const part = content.find((p) => p.lower.includes(word))
    if (!part) continue
    const start = Math.max(0, part.lower.indexOf(word) - 38)
    const end = start + 150
    return (start ? '…' : '') + part.text.slice(start, end) + (part.text.length > end ? '…' : '')
  }
}
