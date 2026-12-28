import type { RibbonPath } from '../../design-system/home/sankey.ts'
import type { RecordItem } from '../../workspace.ts'
import { alignmentSeries } from './alignment.ts'
import type { OverviewData } from './overviewData.ts'
import { projectStage } from './workFlow.ts'

const unset = { id: 'none', label: 'No priority', color: 'var(--muted)', order: 4 }
const priorities = [
  { id: 'Urgent', color: 'var(--negative)' },
  { id: 'High', color: 'var(--warning)' },
  { id: 'Medium', color: 'var(--link)' },
  { id: 'Low', color: 'var(--accent-icon)' },
].map((p, order) => ({ ...p, order, label: p.id }))

export const priorityOptions = [
  { value: 'all', label: 'All priorities' },
  { value: 'top', label: 'Urgent + High' },
  ...[...priorities, unset].map(({ id, label }) => ({ value: id, label })),
]

const roadmap = alignmentSeries.map(({ key, label, color }, order) => ({ id: key, label, color, order }))
const priority = (task: RecordItem) => priorities.find((p) => p.id === task.priority) ?? unset

export function priorityDelivery(
  { allocation, alignment, allProjects }: OverviewData,
  filter: string,
  previous: boolean,
) {
  const status = (task: RecordItem) => alignment.evidence.get(task.id)!.key
  function summarize(tasks: RecordItem[]) {
    const rows = tasks.filter((task) => {
      if (filter === 'top') return task.priority === 'Urgent' || task.priority === 'High'
      return filter === 'all' || priority(task).id === filter
    })
    const aligned = rows.filter((r) => status(r) === 'on').length
    return { rows, aligned, share: rows.length ? (100 * aligned) / rows.length : undefined }
  }
  const period = summarize(previous ? allocation.previous : allocation.current)
  const comparison = summarize(previous ? allocation.current : allocation.previous)
  const project = projectStage(period.rows, new Map(allProjects.map((p) => [p.id, p.title])))
  const paths: RibbonPath[] = period.rows.map((task) => ({
    id: task.id,
    steps: [project(task.projectId), priority(task), roadmap.find((s) => s.id === status(task))!],
  }))
  return { ...period, comparisonShare: comparison.share, paths }
}
