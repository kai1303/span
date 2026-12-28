import type { RecordItem } from '../../workspace.ts'
import type { RibbonPath } from '../../design-system/home/sankey.ts'
import { deadlines } from './performance.ts'
import { projectStage } from './workFlow.ts'

const categories = [
  { label: 'Features', color: 'var(--accent-icon)', tags: ['feature', 'features', 'enhancement'] },
  {
    label: 'Bug fixes',
    color: 'var(--warning)',
    tags: ['bug', 'bug fix', 'bug fixes', 'bugfix', 'defect', 'fix'],
  },
  {
    label: 'Technical debt',
    color: 'var(--link)',
    tags: ['tech debt', 'technical debt', 'refactor', 'refactoring'],
  },
  { label: 'Maintenance', color: 'var(--positive)', tags: ['maintenance', 'chore', 'upkeep'] },
  {
    label: 'Incidents',
    color: 'var(--negative)',
    tags: ['incident', 'incidents', 'incident response', 'postmortem'],
  },
  { label: 'Unclassified', color: 'var(--muted)', tags: [] },
]

const tag = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[-_\s]+/g, ' ')
export function categoryMatches(row: RecordItem) {
  const tags = new Set([...(row.labels ?? []), row.category ?? ''].map(tag))
  return categories.filter((c) => c.tags.some((t) => tags.has(t)))
}

function groupTasks(rows: RecordItem[], incidents: Set<string>) {
  const tasks = rows.filter((r) => r.kind === 'issue')
  const groups = categories.map((): RecordItem[] => [])
  const candidates: RecordItem[] = []
  for (const row of tasks) {
    const matches = categoryMatches(row)
    // A direct incident follow-up is stronger evidence than a generic label.
    const label =
      row.sourceId && incidents.has(row.sourceId)
        ? 'Incidents'
        : matches.length === 1
          ? matches[0].label
          : 'Unclassified'
    if (label === 'Unclassified' && !matches.length && (row.labels?.length ?? 0) < 50) candidates.push(row)
    groups[categories.findIndex((c) => c.label === label)].push(row)
  }
  return { tasks, groups, candidates }
}

export const isRepair = (category: string) => category === 'Bug fixes' || category === 'Incidents'

export function investment(done: RecordItem[], prior: RecordItem[], safe: RecordItem[]) {
  const incidents = new Set(safe.filter((r) => r.kind === 'incident').map((r) => r.id))
  const current = groupTasks(done, incidents)
  const previous = groupTasks(prior, incidents)
  const groups = categories.map(({ label, color }, i) => ({
    label,
    color,
    current: current.groups[i],
    previous: previous.groups[i],
    share: current.tasks.length ? (100 * current.groups[i].length) / current.tasks.length : undefined,
    priorShare: previous.tasks.length ? (100 * previous.groups[i].length) / previous.tasks.length : undefined,
  }))
  return {
    current: current.tasks,
    previous: previous.tasks,
    groups,
    candidates: [...current.candidates, ...previous.candidates],
  }
}

export type Investment = ReturnType<typeof investment>

export function investmentFlow(allocation: Investment, projects: RecordItem[]): RibbonPath[] {
  const project = projectStage(allocation.current, new Map(projects.map((p) => [p.id, p.title])))
  const timing = deadlines(allocation.current)
  const late = new Set(timing.late)
  const unknown = new Set(timing.unknown)
  return allocation.groups.flatMap(({ label, color, current }, order) =>
    current.map(
      (r): RibbonPath => ({
        id: r.id,
        steps: [
          project(r.projectId),
          { id: label, label, color, order },
          unknown.has(r)
            ? { id: 'unknown', label: 'Unknown timing', color: 'var(--muted)' }
            : late.has(r)
              ? { id: 'late', label: 'Late', color: 'var(--negative)' }
              : { id: 'onTime', label: 'On time', color: 'var(--positive)' },
        ],
      }),
    ),
  )
}
