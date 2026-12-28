import type { RecordItem } from '../../workspace.ts'
import { median } from '../workspace/github.ts'
import type { FlowData } from './flowData.ts'
import { isRepair } from './investment.ts'
import type { OverviewData } from './overviewData.ts'
import { deadlines } from './performance.ts'

export const dimensions = ['Projects', 'Categories'] as const
export type Dimension = (typeof dimensions)[number]
export const measures = ['Tasks', 'Cycle time', 'On time', 'Repairs', 'On roadmap', 'Reopened'] as const
export type Measure = (typeof measures)[number]
export type Reading = { value?: number; rows: RecordItem[]; count?: number; unknown?: number }
type Sample = Record<Measure, Reading>
type Group = { id: string; label: string; current: RecordItem[]; previous: RecordItem[] }
type Input = Pick<OverviewData, 'allocation' | 'alignment' | 'allProjects'>
export type Timings = Pick<FlowData, 'done' | 'previousDone'>

function rate(rows: RecordItem[], count: number, unknown = 0): Reading {
  // Keep unknowns in the denominator, but don't imply a measured zero without any evidence.
  return { rows, count, unknown, value: rows.length > unknown ? (100 * count) / rows.length : undefined }
}

export function benchmark(
  { allocation, alignment, allProjects }: Input,
  timings: Timings,
  dimension: Dimension,
) {
  const projects = new Map(allProjects.map((p) => [p.id, p.title]))
  const category = new Map<string, string>()
  for (const group of allocation.groups)
    for (const r of [...group.current, ...group.previous]) category.set(r.id, group.label)
  const cycles = new Map([...timings.done, ...timings.previousDone].map((t) => [t.row.id, t.cycle]))
  const reopens = new Map([...timings.done, ...timings.previousDone].map((t) => [t.row.id, t.reopens]))
  const groups = new Map<string, Group>()
  for (const period of ['current', 'previous'] as const) {
    for (const row of allocation[period]) {
      let id = projects.has(row.projectId) ? 'project/' + row.projectId : 'unmapped'
      let label = projects.get(row.projectId) ?? 'No available project'
      if (dimension === 'Categories') id = label = category.get(row.id)!
      const group: Group = groups.get(id) ?? { id, label, current: [], previous: [] }
      group[period].push(row)
      groups.set(id, group)
    }
  }

  function sample(rows: RecordItem[]): Sample {
    const dates = deadlines(rows)
    const timed = rows.filter((r) => cycles.get(r.id) != null)
    const repairs = rows.filter((r) => isRepair(category.get(r.id)!))
    const unclassified = rows.filter((r) => category.get(r.id) === 'Unclassified')
    return {
      Tasks: { value: rows.length, rows },
      'Cycle time': { value: median(timed.map((r) => cycles.get(r.id)!)) ?? undefined, rows: timed },
      'On time': rate(dates.dated, dates.onTime.length),
      Repairs: rate(rows, repairs.length, unclassified.length),
      'On roadmap': rate(
        rows,
        rows.filter((r) => alignment.evidence.get(r.id)?.key === 'on').length,
        rows.filter((r) => alignment.evidence.get(r.id)?.key === 'unknown').length,
      ),
      Reopened: rate(timed, timed.filter((r) => reopens.get(r.id)! > 0).length),
    }
  }
  const summarize = ({ id, label, current, previous }: Group) => ({
    id,
    label,
    current: sample(current),
    previous: sample(previous),
  })
  // Pool individual tasks before computing medians and rates, even when some groups are hidden.
  const total = summarize({ id: 'all', label: 'All tasks', ...allocation })
  const rows = [...groups.values()]
    .sort((a, b) => b.current.length - a.current.length || a.label.localeCompare(b.label))
    .map(summarize)
  return { total, rows, category, reopens, cycles }
}
