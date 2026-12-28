import type { RecordItem } from '../../workspace.ts'
import type { RibbonPath } from '../../design-system/home/sankey.ts'
import { moveDay } from '../../design-system/dates.ts'
import { completedIn } from './activity.ts'
import { reportable } from './privacy.ts'

const types = new Map([
  ['issue', { id: 'issue', label: 'Tasks', order: 2, color: 'var(--accent-icon)' }],
  ['decision', { id: 'decision', label: 'Decisions', order: 1, color: 'var(--positive)' }],
  ['commitment', { id: 'commitment', label: 'Commitments', order: 0, color: 'var(--warning)' }],
])
function timing(r: RecordItem, today: string) {
  if (r.status === 'Completed') return { id: 'done', label: 'Completed', order: 2, color: 'var(--positive)' }
  if (!r.target) return { id: 'undated', label: 'No due date', order: 4, color: 'var(--muted)' }
  if (r.target < today) return { id: 'late', label: 'Overdue', order: 0, color: 'var(--negative)' }
  if (r.target === today) return { id: 'today', label: 'Due today', order: 1, color: 'var(--warning)' }
  return { id: 'upcoming', label: 'Upcoming', order: 3, color: 'var(--link)' }
}

export function workFlow(
  items: RecordItem[],
  today: string,
  days: number,
  to = today,
  scope?: ReadonlySet<string>,
) {
  const safe = reportable(items)
  const projects = new Map(safe.filter((i) => i.kind === 'project').map((i) => [i.id, i.title]))
  const done = new Set(completedIn(safe, moveDay(to, 1 - days), to))
  const rows = safe.filter(
    (i) =>
      (!scope || scope.has(i.id)) &&
      types.has(i.kind) &&
      i.status !== 'Canceled' &&
      (i.status !== 'Completed' || done.has(i)),
  )
  const project = projectStage(rows, projects)
  const paths: RibbonPath[] = rows.map((r) => ({
    id: r.id,
    steps: [types.get(r.kind)!, project(r.projectId), timing(r, today)],
  }))
  return { paths, rows, completed: rows.filter((i) => i.status === 'Completed').length }
}

export function projectStage(rows: RecordItem[], projects: Map<string, string>) {
  const counts = new Map<string, number>()
  for (const r of rows) {
    if (projects.has(r.projectId)) counts.set(r.projectId, (counts.get(r.projectId) ?? 0) + 1)
  }
  // Keep the busiest projects visible without dropping the rest of the work.
  const top = new Set(
    [...counts]
      .sort(([a, n], [b, m]) => m - n || a.localeCompare(b))
      .slice(0, 5)
      .map(([id]) => id),
  )
  function project(id: string) {
    if (!projects.has(id)) return { id: 'none', label: 'No project', order: 2, color: 'var(--muted)' }
    if (!top.has(id)) return { id: 'other', label: 'Other projects', order: 1, color: 'var(--overlay-muted)' }
    return { id: 'project:' + id, label: projects.get(id)! }
  }
  return project
}
