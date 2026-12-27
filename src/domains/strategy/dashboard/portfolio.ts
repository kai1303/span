import type { RecordItem } from '../../../workspace.ts'
import { allocations, investmentReturn, objectiveProgress } from '../domain.ts'
import { quarters } from '../objectives/filters.ts'
import { objectiveRows } from '../objectives/model.ts'
import { fmt } from '../format.ts'
import { sections } from '../sections.ts'

export type { Section } from '../sections.ts'
export const initial = { query: '', period: '', status: '', owner: '', objective: '' }
export type Filters = typeof initial
export const currency = (r: RecordItem) => (r.unit || 'USD').toUpperCase()
export const realized = (r: RecordItem) =>
  investmentReturn({ baseline: r.actualCost, value: r.actualBenefit })
export const seats = (r: RecordItem) => r.kind === 'budget' && r.category === 'Headcount'
export const compact = (n: number) =>
  n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 })
export const amount = (n?: number) => (n == null ? '—' : fmt(n))
export function portfolio(items: RecordItem[], today: string) {
  const links = new Map(items.map((r) => [r.id, r]))
  const objectives = objectiveRows(items, today)
  const rows = items.filter((r) => sections.some((k) => k === r.kind))
  const search = new Map(
    rows.map((r) => {
      const values = [r.baseline, r.value, r.goal, r.actualCost, r.actualBenefit].flatMap((n) =>
        n == null ? [] : [String(n), fmt(n), compact(n)],
      )
      const refs = [r.owner, r.objectiveId, r.projectId, ...(r.people ?? [])].map(
        (id) => links.get(id ?? '')?.title,
      )
      const roi = r.kind === 'strategy' ? investmentReturn(r) : undefined
      return [
        r.id,
        [
          r.title,
          r.body,
          r.status,
          r.category,
          ...(r.labels ?? []),
          ...refs,
          ...values,
          objectives.details.get(r.id)?.search,
          seats(r) ? 'headcount seats' : r.kind === 'objective' ? r.unit : currency(r),
          roi != null ? roi + '%' : undefined,
          realized(r) != null ? realized(r) + '%' : undefined,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase(),
      ]
    }),
  )
  return { links, objectives, rows, search }
}
export type Portfolio = ReturnType<typeof portfolio>
export function matches(index: Portfolio, filter: Filters) {
  const query = filter.query.trim().toLowerCase()
  return index.rows.filter(
    (r) =>
      (!filter.status || filter.status === r.status) &&
      (!filter.owner || (r.owner || '-') === filter.owner) &&
      (!filter.period || quarters(r).includes(filter.period)) &&
      (!filter.objective || (r.kind === 'objective' ? r.id : r.objectiveId) === filter.objective) &&
      index.search.get(r.id)!.includes(query),
  )
}
export function totals(rows: RecordItem[], unit: string) {
  const active = rows.filter((r) => r.status !== 'Canceled')
  const goals = active.filter((r) => r.kind === 'objective')
  const scores = goals.flatMap((r) => objectiveProgress(r) ?? [])
  const spend = active.filter((r) => r.kind === 'budget' && !seats(r) && currency(r) === unit)
  const funds = allocations(spend)[0]
  const capacity = allocations(active.filter(seats))[0]
  const plans = active.filter(
    (r) => r.kind === 'strategy' && currency(r) === unit && investmentReturn(r) != null,
  )
  let cost = 0,
    benefit = 0
  for (const r of plans) {
    cost += r.baseline!
    benefit += r.value!
  }
  const progress = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : undefined
  return {
    goals,
    progress,
    spend,
    funds,
    capacity,
    plans,
    cost,
    benefit,
    roi: investmentReturn({ baseline: cost, value: benefit }),
  }
}
export type Totals = ReturnType<typeof totals>
export function allocation(plans: RecordItem[], links: Portfolio['links']) {
  const slices = new Map<string, number>()
  for (const r of plans) {
    const label = links.get(r.objectiveId ?? '')?.title ?? 'No objective'
    slices.set(label, (slices.get(label) ?? 0) + r.baseline!)
  }
  return Array.from(slices, ([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)
}

export function money(row: RecordItem, n?: number) {
  return n == null ? '—' : amount(n) + ' ' + (seats(row) ? 'seats' : currency(row))
}
export const percent = (n?: number) => (n == null ? '—' : amount(n) + '%')
