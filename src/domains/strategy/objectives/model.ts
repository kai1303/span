import type { KeyResult, RecordItem } from '../../../workspace.ts'
import { objectiveProgress } from '../domain.ts'
import { active, projectHealth, unresolved } from '../../delivery/domain.ts'

export const healths = ['On track', 'At risk', 'Behind', 'Completed', 'Unassessed', 'Canceled'] as const
export type Health = (typeof healths)[number]
export const colors: Record<Health, string> = {
  'On track': 'var(--positive)',
  'At risk': 'var(--warning)',
  Behind: 'var(--negative)',
  Completed: 'var(--accent-icon)',
  Unassessed: 'var(--muted)',
  Canceled: 'var(--muted)',
}

export function results(item: RecordItem): KeyResult[] {
  const { id, baseline = 0, value, goal, unit, history } = item
  return [
    { id, title: item.resultTitle || 'Primary measurement', baseline, value, goal, unit, history },
    ...(item.keyResults ?? []),
  ]
}
export function expectedProgress(item: RecordItem, today: string) {
  if (!item.start || !item.target) return undefined
  if (today >= item.target) return 100
  if (today <= item.start) return 0
  const start = Date.parse(item.start)
  return Math.round((100 * (Date.parse(today) - start)) / (Date.parse(item.target) - start))
}
export function healthFor(item: RecordItem, today: string): Health {
  if (item.status === 'Canceled') return 'Canceled'
  const score = objectiveProgress(item)
  if (score === 100) return 'Completed'
  if (score == null) return 'Unassessed'
  if (item.target && today >= item.target) return 'Behind'
  const expected = expectedProgress(item, today)
  if (expected == null || today < item.start) return 'Unassessed'
  const gap = expected - score
  return gap <= 0 ? 'On track' : gap <= 15 ? 'At risk' : 'Behind'
}
export function measurements(result: KeyResult) {
  const unit = result.unit ?? ''
  const amount = (n?: number) =>
    n == null
      ? '—'
      : n.toLocaleString('en-US', { maximumFractionDigits: 6 }) + (unit && unit !== '%' ? ' ' : '') + unit
  return [result.baseline ?? 0, result.value, result.goal].map(amount)
}
export function objectiveRows(items: RecordItem[], today: string) {
  const index = new Map(items.map((item) => [item.id, item]))
  const linked = new Map<string, RecordItem[]>()
  for (const item of items) {
    if (!item.objectiveId) continue
    const group = linked.get(item.objectiveId) ?? []
    group.push(item)
    linked.set(item.objectiveId, group)
  }
  const openRisks = items.filter((r) => unresolved(r, items))
  const rows = items.filter((r) => r.kind === 'objective')
  const details = new Map(
    rows.map((item) => {
      const related = linked.get(item.id) ?? []
      const projects = related
        .filter((r) => r.kind === 'project')
        .map((project) => ({
          project,
          health: active(project) ? projectHealth(project, items, today) : project.status,
        }))
      const risks = projects.filter((p) => p.health === 'Off track' || p.health === 'At risk')
      const projectIds = new Set(projects.map(({ project }) => project.id))
      const blockers = openRisks.filter((r) => projectIds.has(r.projectId))
      const initiatives = related.filter((r) => r.kind === 'strategy')
      const metrics = related.filter((r) => r.kind === 'metric')
      const owner = index.get(item.owner ?? '')
      const keys = results(item)
      const health = healthFor(item, today)
      const search = [
        item.title,
        item.body,
        owner?.title ?? 'Unassigned',
        health,
        item.status,
        ...(item.labels ?? []),
        ...keys.map((k) => k.title),
        ...blockers.map((r) => r.title),
        ...related.map((r) => r.title),
        ...(item.people ?? []).map((id) => index.get(id)?.title),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return [
        item.id,
        {
          keys,
          owner,
          projects,
          metrics,
          blockers,
          initiatives,
          risks,
          health,
          search,
          score: objectiveProgress(item),
          expected: expectedProgress(item, today),
        },
      ]
    }),
  )
  return { rows, details }
}
export type Index = ReturnType<typeof objectiveRows>
export type Detail = NonNullable<ReturnType<Index['details']['get']>>
