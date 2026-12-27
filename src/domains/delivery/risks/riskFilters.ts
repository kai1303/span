import { exposure } from '../policy.ts'
import type { RiskRow } from './riskReview.ts'

export const layouts = ['List', 'Board', 'Dependency map'] as const
export type RiskLayout = (typeof layouts)[number]
const labels = {
  all: 'All',
  open: 'Open',
  dependencies: 'Dependencies',
  high: 'High or critical',
  overdue: 'Overdue',
}
type Scope = keyof typeof labels
const scopes = Object.keys(labels) as Scope[]
export type RiskFilters = {
  scope: Scope
  query: string
  severity: string
  project: string
  owner: string
  status: string
}
export const initial: RiskFilters = {
  scope: 'open',
  query: '',
  severity: '',
  project: '',
  owner: '',
  status: '',
}

function matches(row: RiskRow, scope: Scope) {
  switch (scope) {
    case 'all':
      return true
    case 'open':
      return row.open
    case 'dependencies':
      return row.dependency && row.open
    case 'high':
      return row.open && (row.severity === 'Critical' || row.severity === 'High')
    case 'overdue':
      return row.overdue
  }
}

export function filterRisks(rows: RiskRow[], filters: RiskFilters, layout: RiskLayout) {
  const map = layout === 'Dependency map'
  const base = map ? rows.filter((r) => r.dependency) : rows
  const query = filters.query.trim().toLowerCase()
  const filtered = base.filter(({ item, owner, project, upstream, severity, source }) => {
    if (filters.status && item.status !== filters.status) return false
    if (filters.severity && severity !== filters.severity) return false
    if (
      filters.project &&
      (filters.project === '-' ? !!project : ![project?.id, upstream?.id].includes(filters.project))
    )
      return false
    if (filters.owner && (owner?.id ?? '-') !== filters.owner) return false
    return (
      !query ||
      [item.title, item.body, item.category, source, severity, project?.title, owner?.title]
        .join(' ')
        .toLowerCase()
        .includes(query)
    )
  })
  const tabs = scopes.map((key) => ({
    key,
    label: labels[key],
    count: filtered.filter((row) => matches(row, key)).length,
  }))
  return { tabs, total: base.length, visible: filtered.filter((row) => matches(row, filters.scope)) }
}

export const columns = {
  title: 'Risk / Dependency',
  severity: 'Severity',
  owner: 'Owner',
  status: 'Status',
  due: 'Due',
}
export type SortKey = keyof typeof columns
export type Sort = { key: SortKey; descending: boolean }
export function sortRisks(rows: RiskRow[], sort: Sort) {
  const value = (row: RiskRow) => {
    switch (sort.key) {
      case 'title':
        return row.item.title
      case 'owner':
        return row.owner?.title
      case 'status':
        return row.item.status
      case 'due':
        return row.item.target
      case 'severity':
        return String(exposure.indexOf(row.severity))
    }
  }
  return [...rows].sort((a, b) => {
    const av = value(a),
      bv = value(b)
    if (Boolean(av) !== Boolean(bv)) return av ? -1 : 1
    return (
      (av ?? '').localeCompare(bv ?? '') * (sort.descending ? -1 : 1) ||
      Number(b.open) - Number(a.open) ||
      (a.item.target || '~').localeCompare(b.item.target || '~') ||
      a.item.title.localeCompare(b.item.title)
    )
  })
}
