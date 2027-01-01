import { snippet, type Passage } from './snippets.ts'
import { matchesOperators, type Criteria } from './operators.ts'
import { hasWorkflow } from '../../../collections/filters.ts'
import { buildEngine, type Entry, type Match } from './engine.ts'
import { stages, type RecordItem } from '../../../workspace.ts'

export const scopes = ['All', 'Tasks', 'Projects', 'Documents'] as const
export type Scope = (typeof scopes)[number]
export const fields = {
  person: 'Person',
  project: 'Project',
  status: 'Status',
  label: 'Label',
}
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
      choices.push({
        field: row.kind === 'project' ? 'project' : 'person',
        label: row.title,
        value: row.id,
      })
    for (const value of row.labels ?? []) labels.add(value)
  }
  choices.sort((a, b) => a.label.localeCompare(b.label))
  for (const value of stages) choices.push({ field: 'status', label: value, value })
  for (const value of [...labels].sort()) choices.push({ field: 'label', label: value, value })
  return { search, choices, byId }
}

export type Index = ReturnType<typeof searchIndex>
const priority = {
  Planned: 0,
  'In Progress': 0,
  Backlog: 1,
  Completed: 2,
  Canceled: 3,
}

export function results(
  index: Index,
  query: string,
  filters: Criteria,
  tab: Scope,
  newest = false,
  matches?: Match[],
  related = false,
  recent: string[] = [],
) {
  const counts = { All: 0, Tasks: 0, Projects: 0, Documents: 0 }
  const hits = []
  const titleQuery = query.trim().toLowerCase().replace(/["“”]/gu, '')
  for (const hit of index.search(query, matches)) {
    const { row, people } = hit.entry
    if (!matchesOperators(row, filters)) continue
    if (filters.person && !people.includes(filters.person)) continue
    if (filters.project && row.projectId !== filters.project && row.id !== filters.project) continue
    if (filters.status && (!hasWorkflow(row.kind) || row.status !== filters.status)) continue
    if (filters.label && !row.labels?.includes(filters.label)) continue
    counts.All++
    const group = scope(row)
    if (group) counts[group]++
    if (tab === 'All' || tab === group) {
      const recency = recent.indexOf(row.id)
      const title = hit.entry.title
      const active = hasWorkflow(row.kind)
        ? ['Planned', 'In Progress'].includes(row.status)
        : row.kind === 'incident' && row.incident?.resolvedAt == null
      const bonus = titleQuery
        ? (title.startsWith(titleQuery) ? 0.04 : title.includes(titleQuery) ? 0.02 : 0) +
          (active ? 0.015 : 0) +
          (recency < 0 ? 0 : 0.03 - recency * 0.001)
        : 0
      hits.push({
        ...hit,
        relevance: hit.score + bonus * (matches ? 1 : hit.score),
        stage: hasWorkflow(row.kind) ? priority[row.status] : 0,
      })
    }
  }
  hits.sort(
    (a, b) =>
      (newest ? 0 : a.rank - b.rank || b.relevance - a.relevance || (related ? 0 : a.stage - b.stage)) ||
      b.entry.row.updated - a.entry.row.updated ||
      a.entry.title.localeCompare(b.entry.title),
  )
  return { counts, hits }
}

export function excerpt({ content, title, text }: Entry, terms: string[], passage?: Passage) {
  if (!terms.length) return
  const body = snippet(text, terms, passage)
  if (body) return body
  const missing = terms.filter((t) => !title.includes(t))
  return snippet(
    content.slice(text.length).map((p) => p.text),
    missing,
  )
}
