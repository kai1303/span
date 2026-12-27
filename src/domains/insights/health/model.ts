import type { RecordItem } from '../../../workspace.ts'
import { isOneOnOne } from '../../people/domain.ts'
import { weeklyRatings } from './trends.ts'
import { pulseName } from '../overviewData.ts'
import { pulseTrends, type coverage } from '../team.ts'
import type { InsightRange } from '../view.ts'

export const defaults = { search: '', project: '', dimension: '', rating: '' }
export type Filters = typeof defaults
export type Snapshot = ReturnType<typeof coverage>
export type Inspect = (title: string, rows: RecordItem[]) => void
export const dimension = (r: RecordItem) => r.category || 'Morale'
export const scores = [1, 2, 3, 4, 5]
export const colors = ['var(--accent-icon)', 'var(--positive)', 'var(--warning)']

export function healthData(items: RecordItem[], range: InsightRange, filters: Filters) {
  const { from, to, days } = range
  const projects = new Map(items.filter((i) => i.kind === 'project').map((i) => [i.id, i.title]))
  const team = new Set(items.filter((i) => i.kind === 'person').map((i) => i.id))
  const term = filters.search.trim().toLowerCase()
  const onlyPulse = !!(filters.dimension || term || filters.rating)
  const within = (i: RecordItem) => i.start >= from && i.start <= to
  const inProject = (i: RecordItem) => !filters.project || filters.project === i.projectId
  const pulses = items.filter(
    (i) => i.kind === 'pulse' && i.status !== 'Canceled' && scores.includes(i.value!),
  )
  const filtered = pulses.filter((i) => {
    const key = dimension(i)
    return (
      inProject(i) &&
      (!filters.dimension || filters.dimension === key) &&
      (!filters.rating || String(i.value) === filters.rating) &&
      (!term ||
        [i.title, projects.get(i.projectId), key, pulseName(key)].some((text) =>
          text?.toLowerCase().includes(term),
        ))
    )
  })
  const signals = pulseTrends(filtered, to, days)
    .map((s, index) => ({ ...s, color: colors[index], name: pulseName(s.label) }))
    .filter((s) => !filters.dimension || s.label === filters.dimension)
  const weekly = days > 30 && signals.some((s) => s.data.length > 14)
  const trends = signals.map((s) => ({ ...s, data: weekly ? weeklyRatings(s.rows, from) : s.data }))
  const history = filtered
    .filter(within)
    .sort((a, b) => b.start.localeCompare(a.start) || b.updated - a.updated)
  const meetings = items.filter(
    (i) =>
      isOneOnOne(i) &&
      i.status === 'Completed' &&
      i.people?.length === 1 &&
      team.has(i.people[0]) &&
      inProject(i) &&
      within(i),
  )
  const events = onlyPulse
    ? history
    : [...history, ...meetings].sort((a, b) => b.start.localeCompare(a.start))
  const distribution = scores.map((n) => ({
    label: String(n),
    values: Object.fromEntries(signals.map((s) => [s.label, s.rows.filter((r) => r.value === n).length])),
  }))
  return {
    projects,
    onlyPulse,
    signals: trends,
    weekly,
    history,
    meetings,
    events,
    distribution,
    total: pulses.filter(within).length,
  }
}
export type HealthData = ReturnType<typeof healthData>
