import type { RecordItem } from '../../../workspace.ts'
import type { Index } from './model.ts'

export const initial = { query: '', period: '', owner: '', health: '', status: '' }
export type Filters = typeof initial
export const scopes = ['All', 'On track', 'At risk', 'Behind', 'Completed'] as const
export type Scope = (typeof scopes)[number]

export function quarters(item: RecordItem) {
  if (!item.start && !item.target) return ['Undated']
  const ordinal = (date: string) =>
    Number(date.slice(0, 4)) * 4 + Math.floor((Number(date.slice(5, 7)) - 1) / 3)
  const start = ordinal(item.start || item.target)
  const end = ordinal(item.target || item.start)
  const periods: string[] = []
  for (let q = start; q <= end; q++) periods.push('Q' + ((q % 4) + 1) + ' ' + Math.floor(q / 4))
  return periods
}
export function filterObjectives({ rows, details }: Index, filters: Filters) {
  const query = filters.query.trim().toLowerCase()
  return rows.filter((item) => {
    const row = details.get(item.id)!
    return (
      (!filters.owner || (row.owner?.id ?? '-') === filters.owner) &&
      (!filters.period || quarters(item).includes(filters.period)) &&
      (!filters.status || filters.status === item.status) &&
      (!filters.health || filters.health === row.health) &&
      row.search.includes(query)
    )
  })
}
export function byHealth(rows: RecordItem[], index: Index, scope: Scope) {
  return scope === 'All' ? rows : rows.filter((item) => index.details.get(item.id)?.health === scope)
}
export function healthTabs(rows: RecordItem[], index: Index) {
  return scopes.map((key) => ({ key, label: key, count: byHealth(rows, index, key).length }))
}
