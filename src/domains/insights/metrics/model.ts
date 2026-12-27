import type { RecordItem } from '../../../workspace.ts'
import type { InsightRange } from '../view.ts'
import { indicators, lowerIsBetter, metricGroup, trend } from '../indicators.ts'
import { reportable } from '../privacy.ts'

export const states = ['On target', 'Off target', 'No target', 'No reading'] as const
export type State = (typeof states)[number]
export type Filters = { search: string; project: string; group: string; status: string }
export const defaultFilters: Filters = { search: '', project: '', group: '', status: '' }

export function reading(item: RecordItem, range: InsightRange, project: string) {
  const history = trend(item, range.to, range.days)
  const lower = lowerIsBetter(item)
  const { gap, delta, value } = history
  const status: State =
    value == null
      ? 'No reading'
      : gap == null
        ? 'No target'
        : (lower ? gap <= 0 : gap >= 0)
          ? 'On target'
          : 'Off target'
  const improvement = delta == null || delta === 0 ? undefined : lower ? delta < 0 : delta > 0
  return {
    ...history,
    item,
    project,
    status,
    improvement,
    lower,
    group: metricGroup(item) ?? 'Ungrouped',
    unit: item.unit?.trim() ?? '',
  }
}
export type Reading = ReturnType<typeof reading>
export const formatValue = (value: number | undefined, unit: string) =>
  value == null
    ? '—'
    : value.toLocaleString('en-US', { maximumSignificantDigits: 8 }) +
      (unit && !/^[%/]/.test(unit) ? ' ' : '') +
      unit
export const goalLabel = (r: Reading) =>
  r.item.goal == null ? '—' : (r.lower ? '≤ ' : '≥ ') + formatValue(r.item.goal, r.unit)
export const statusColor = (s: State) =>
  s === 'On target' ? 'var(--positive)' : s === 'Off target' ? 'var(--warning)' : 'var(--muted)'

export function metricIndex(items: RecordItem[], range: InsightRange) {
  const safe = reportable(items)
  const names = new Map(safe.filter((i) => i.kind === 'project').map((i) => [i.id, i.title]))
  const rows = indicators(safe, '').metrics.map((i) =>
    reading(i, range, names.get(i.projectId) ?? 'No project'),
  )
  const projects = [...new Map(rows.map((r) => [r.item.projectId || 'none', r.project])).entries()].sort(
    ([, a], [, b]) => a.localeCompare(b),
  )
  return { rows, projects }
}

export function filterMetrics(rows: Reading[], filters: Filters) {
  const { project, group, status, search } = filters
  const words = search.toLowerCase().trim().split(/\s+/)
  return rows.filter((r) => {
    if (
      (project && (r.item.projectId || 'none') !== project) ||
      (group && r.group !== group) ||
      (status && r.status !== status)
    )
      return false
    const text = [r.item.title, r.project, r.group, r.item.category, ...(r.item.labels ?? [])]
      .join(' ')
      .toLowerCase()
    return words.every((w) => text.includes(w))
  })
}
export function attainment(rows: Reading[]) {
  const counts = states.map((label) => ({
    label,
    value: rows.filter((r) => r.status === label).length,
    color: statusColor(label),
  }))
  const met = counts[0].value
  const tracked = met + counts[1].value
  return { counts, met, tracked, percent: tracked ? Math.round((met * 100) / tracked) : undefined }
}
export function projectScores(rows: Reading[]) {
  const groups = new Map<string, Reading[]>()
  for (const row of rows) {
    const id = row.item.projectId || 'none'
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id)!.push(row)
  }
  return [...groups]
    .map(([id, list]) => ({ id, name: list[0].project, ...attainment(list) }))
    .sort((a, b) => (a.percent ?? 101) - (b.percent ?? 101) || a.name.localeCompare(b.name))
}
