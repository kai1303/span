import { completionTrend } from './completionTrend.ts'
import type { RecordItem } from '../../workspace.ts'
import type { Investment } from './investment.ts'
import type { InsightRange } from './view.ts'

export const alignmentSeries = [
  { key: 'on', label: 'On roadmap', color: 'var(--positive)' },
  { key: 'off', label: 'Off roadmap', color: 'var(--warning)' },
  { key: 'unknown', label: 'Unmapped', color: 'var(--muted)' },
] as const
type Key = (typeof alignmentSeries)[number]['key']
type Evidence = { key: Key; reason: string }

function classify(
  task: RecordItem,
  project: RecordItem | undefined,
  objectives: Map<string, RecordItem>,
): Evidence {
  const tags = new Set(
    task.labels?.map((label) =>
      label
        .trim()
        .toLowerCase()
        .replace(/[-_\s]+/g, ' '),
    ),
  )
  const on = tags.has('on roadmap')
  const off = tags.has('off roadmap')
  if (on && off) return { key: 'unknown', reason: 'Conflicting roadmap labels' }
  if (on || off) return { key: on ? 'on' : 'off', reason: 'Task label' }
  const id = task.objectiveId || project?.objectiveId
  if (!id)
    return {
      key: 'unknown',
      reason: !task.projectId
        ? 'No project or objective'
        : project
          ? 'No objective linked'
          : 'Project unavailable',
    }
  const objective = objectives.get(id)
  return objective
    ? {
        key: 'on',
        reason: (task.objectiveId ? 'Task objective · ' : 'Project objective · ') + objective.title,
      }
    : { key: 'unknown', reason: 'Objective unavailable' }
}

const share = (n: number, total: number) => (total ? (100 * n) / total : undefined)

// The two periods use the same current links and labels, including for historical ranges.
export function roadmapAlignment({ current, previous }: Investment, safe: RecordItem[]) {
  const projects = new Map(
    safe.filter((r) => r.kind === 'project' && r.status !== 'Canceled').map((r) => [r.id, r]),
  )
  const objectives = new Map(
    safe.filter((r) => r.kind === 'objective' && r.status !== 'Canceled').map((r) => [r.id, r]),
  )
  const evidence = new Map<string, Evidence>()
  const byProject = new Map<string, RecordItem[]>()
  for (const task of [...current, ...previous]) {
    evidence.set(task.id, classify(task, projects.get(task.projectId), objectives))
  }
  const matches = (task: RecordItem, key: string) => evidence.get(task.id)?.key === key
  const groups = alignmentSeries.map((s) => {
    const rows = current.filter((task) => matches(task, s.key))
    const prior = previous.filter((task) => matches(task, s.key))
    return {
      ...s,
      current: rows,
      previous: prior,
      share: share(rows.length, current.length),
      priorShare: share(prior.length, previous.length),
    }
  })
  for (const task of current) {
    const id = projects.has(task.projectId) ? task.projectId : ''
    const rows = byProject.get(id) ?? []
    rows.push(task)
    byProject.set(id, rows)
  }
  const breakdown = Array.from(byProject, ([id, rows]) => {
    const project = projects.get(id)
    const objective = project?.objectiveId ? objectives.get(project.objectiveId) : undefined
    const aligned = rows.filter((task) => matches(task, 'on')).length
    return { id, project, objective, rows, aligned, share: share(aligned, rows.length) }
  }).sort((a, b) => b.aligned - a.aligned || b.rows.length - a.rows.length)
  return { groups, breakdown, evidence }
}

export type RoadmapAlignment = ReturnType<typeof roadmapAlignment>

export function alignmentTrend(range: InsightRange, { groups }: RoadmapAlignment) {
  return completionTrend(range, groups)
}
