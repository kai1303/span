import { identifier } from '../editor/identifier.ts'
import { isOneOnOne } from '../domains/people/domain.ts'
import { byRecent, type Kind, type RecordItem } from '../workspace.ts'

export function collectionRows(page: string, kind: Kind, items: RecordItem[]) {
  if (page === 'one-on-ones')
    return items
      .filter(isOneOnOne)
      .sort((a, b) => (b.start + (b.time ?? '')).localeCompare(a.start + (a.time ?? '')))
  const rows = items.filter((r) => r.kind === kind || (page === 'documents' && r.kind === 'link'))
  if (kind === 'person' || kind === 'stakeholder') return rows.sort((a, b) => a.title.localeCompare(b.title))
  return byRecent(rows)
}
export function recordKeywords(row: RecordItem) {
  return [
    row.id,
    identifier(row),
    row.summary,
    row.category,
    row.role,
    row.health,
    ...(row.labels ?? []),
    row.body,
  ].join(' ')
}

export function filterRows(rows: RecordItem[], items: RecordItem[], query: string, status: string) {
  const value = query.trim().toLowerCase()
  const labels = new Map(items.map((r) => [r.id, r.title]))
  return rows.filter((r) => {
    if (status && r.status !== status) return false
    if (!value) return true
    const links = [r.owner, r.projectId, r.objectiveId, r.sourceId, ...(r.people ?? [])].map(
      (id) => id && labels.get(id),
    )
    return [r.title, recordKeywords(r), ...links].join(' ').toLowerCase().includes(value)
  })
}
export const hasWorkflow = (kind: Kind) =>
  [
    'project',
    'issue',
    'meeting',
    'decision',
    'commitment',
    'delegation',
    'risk',
    'objective',
    'strategy',
    'growth',
  ].includes(kind)
