import type { RecordItem } from '../../workspace.ts'

type Result = Pick<RecordItem, 'baseline' | 'value' | 'goal'>
type Investment = Pick<RecordItem, 'baseline' | 'value'>
type Allocation = Pick<RecordItem, 'kind' | 'category' | 'unit' | 'goal' | 'value' | 'status'>

function ratioFor({ baseline = 0, value, goal }: Result) {
  if (value == null || goal == null || goal === baseline) return undefined
  const ratio = (value - baseline) / (goal - baseline)
  return Math.min(100, Math.max(0, 100 * ratio))
}

export function objectiveProgress(item: Result & Pick<RecordItem, 'keyResults'>) {
  const scores = [item, ...(item.keyResults ?? [])].map(ratioFor)
  if (scores.some((value) => value == null)) return undefined
  const mean = scores.reduce<number>((sum, score) => sum + score!, 0) / scores.length
  return scores.every((score) => score === 100) ? 100 : Math.min(99, Math.round(mean))
}

export function investmentReturn({ baseline: cost, value: benefit }: Investment) {
  if (cost == null || cost <= 0 || benefit == null) return undefined
  return Math.round((1000 * (benefit - cost)) / cost) / 10
}

export function allocations(items: Allocation[]) {
  const totals = new Map<string, { unit: string; actual: number; approved: number }>()
  for (const item of items) {
    if (item.kind !== 'budget' || item.status === 'Canceled') continue
    const unit = item.category === 'Headcount' ? 'seats' : (item.unit || 'USD').toUpperCase()
    const total = totals.get(unit) ?? { unit, actual: 0, approved: 0 }
    total.actual += item.value ?? 0
    total.approved += item.goal ?? 0
    totals.set(unit, total)
  }
  return [...totals.values()].map((row) => ({ ...row, remaining: row.approved - row.actual }))
}

export function validate(item: RecordItem, _items: RecordItem[]) {
  const { kind, goal, value, baseline = 0 } = item
  if (!['objective', 'strategy', 'budget'].includes(kind)) return
  if (kind === 'objective') {
    if (![baseline, goal, value].every(Number.isFinite))
      throw Error('Provide a baseline, current measurement and goal.')
    if (goal === baseline) throw Error('Choose a target different from the baseline.')
    if (item.resultTitle != null && !item.resultTitle.trim())
      throw Error('Enter a key result name or leave it empty.')
    const ids = new Set<string>()
    for (const result of item.keyResults ?? []) {
      if (!result.title.trim() || !result.id || ids.has(result.id))
        throw Error('Give each key result a name and unique ID.')
      ids.add(result.id)
      if (
        ![result.baseline, result.value, result.goal].every(Number.isFinite) ||
        result.goal === result.baseline
      )
        throw Error('Enter a baseline, current value and a different target for each key result.')
    }
  }
  if (kind === 'strategy') {
    const { effortDays, actualBenefit, actualCost } = item
    if (effortDays != null && (!Number.isFinite(effortDays) || effortDays <= 0))
      throw Error('Enter a positive number of person-days.')
    if (actualCost != null || actualBenefit != null) {
      if (
        !Number.isFinite(actualCost) ||
        actualCost! <= 0 ||
        !Number.isFinite(actualBenefit) ||
        actualBenefit! < 0
      )
        throw Error('Enter a positive actual cost and a non-negative realized benefit.')
      if (item.baseline == null || value == null)
        throw Error('Enter estimates before comparing realized returns.')
    }
    if (item.baseline == null && item.value == null) return
    if (!Number.isFinite(baseline) || baseline <= 0 || !Number.isFinite(value) || value! < 0)
      throw Error('Enter a positive cost and a non-negative expected benefit, or leave both blank.')
  }
  if (kind === 'budget') {
    if (![value, goal].every(Number.isFinite) || value! < 0 || goal! < 0)
      throw Error('Actual and approved amounts must be non-negative.')
    if (item.category === 'Headcount' && ![value, goal].every(Number.isInteger))
      throw Error('Headcount must use whole seats.')
  }
  if (
    (kind === 'strategy' || (kind === 'budget' && item.category !== 'Headcount')) &&
    item.unit &&
    !/^[A-Za-z]{3}$/.test(item.unit)
  )
    throw Error('Enter a three-letter currency code such as USD.')
}
