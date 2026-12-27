import type { RecordItem } from '../../workspace.ts'
import { dateKey, moveDay } from '../../design-system/dates.ts'

import { matchingPreset } from './presets.ts'

export const families = ['Delivery', 'Quality', 'Reliability', 'Business'] as const
export const metricGroup = (item: RecordItem) =>
  families.find((group) => item.labels?.includes('Metric: ' + group)) ??
  (item.labels?.includes('Metric: Ungrouped') ? undefined : matchingPreset(item)?.group)
export function groupLabels(item: RecordItem, group: string) {
  const rest = (item.labels ?? []).filter((label) => !label.startsWith('Metric: '))
  return group || matchingPreset(item) ? [...rest, 'Metric: ' + (group || 'Ungrouped')] : rest
}

export function lowerIsBetter(item: RecordItem) {
  if (item.labels?.includes('Target: Lower')) return true
  if (item.labels?.includes('Target: Higher')) return false
  return matchingPreset(item)?.lower ?? false
}

export function targetLabels(item: RecordItem, lower: boolean) {
  const rest = (item.labels ?? []).filter((l) => l !== 'Target: Lower' && l !== 'Target: Higher')
  return [...rest, lower ? 'Target: Lower' : 'Target: Higher']
}
export function indicators(items: RecordItem[], id: string) {
  const metrics = items.filter(
    (i) => i.kind === 'metric' && i.status !== 'Canceled' && Number.isFinite(i.value),
  )
  return { metrics, selected: metrics.find((i) => i.id === id) ?? metrics[0] }
}
export function trend(item: RecordItem, today: string, days: number, _custom = false) {
  const from = moveDay(today, 1 - days)
  const data = (item.history ?? [])
    .filter((p) => p.date >= from && p.date <= today && Number.isFinite(p.value))
    .sort((a, b) => a.date.localeCompare(b.date))
  // The live value can only refine a reading dated on the last recorded day.
  const last = data.at(-1)
  const current =
    last?.date === today &&
    (!item.updated || dateKey(new Date(item.updated)) === today) &&
    !item.history?.some((p) => p.date > today)
  const value = current && Number.isFinite(item.value) ? item.value : last?.value
  if (last && value != null && value !== last.value) data[data.length - 1] = { ...last, value }
  const gap = item.goal == null || value == null ? undefined : Number((value - item.goal).toPrecision(12))
  const suffix = item.unit === '%' ? ' pp' : item.unit ? ' ' + item.unit : ''
  const distance =
    gap == null
      ? undefined
      : gap === 0
        ? 'At goal'
        : Math.abs(gap) + suffix + (gap < 0 ? ' below goal' : ' above goal')
  const priorStart = moveDay(from, -days)
  const previous = (item.history ?? [])
    .filter((p) => p.date < from && p.date >= priorStart && Number.isFinite(p.value))
    .sort((a, b) => b.date.localeCompare(a.date))[0]
  const spark = previous && data.length ? [previous, ...data] : data
  const delta =
    previous && data.length ? Number((data.at(-1)!.value - previous.value).toPrecision(12)) : undefined
  const change = delta == null ? undefined : (delta > 0 ? '+' : '') + delta + suffix
  return { data, distance, change, spark, value, previous, delta, gap }
}
