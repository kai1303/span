import type { RecordItem } from '../../../workspace.ts'
import { active, exposure, unresolved } from '../domain.ts'

const reviewCategory = 'Risk review'

export function riskRegister(items: RecordItem[], today: string) {
  const records = new Map(items.map((r) => [r.id, r]))
  const tasks = new Map<string, RecordItem[]>()
  for (const item of items) {
    if (item.kind !== 'issue' || !item.sourceId || !active(item)) continue
    const group = tasks.get(item.sourceId) ?? []
    group.push(item)
    tasks.set(item.sourceId, group)
  }
  return items
    .filter((r) => r.kind === 'risk')
    .map((item) => {
      const dependency = item.category === 'Dependency'
      const upstream = dependency && item.sourceId ? records.get(item.sourceId) : undefined
      const project = records.get(item.projectId)
      const owner = records.get(item.owner || '')
      const open = unresolved(item, items)
      const severity = exposure.find((level) => level === item.health) ?? 'Medium'
      const followUps = (tasks.get(item.id) ?? []).sort((a, b) =>
        (a.target || '~').localeCompare(b.target || '~'),
      )
      const review = followUps.find((t) => t.category === reviewCategory)
      const overdue = !!(open && item.target && item.target < today)
      const relation = dependency ? (open ? 'Blocks' : 'Linked to') : 'Affects'
      const source = dependency
        ? upstream?.title || (item.sourceId ? 'Missing project' : 'External dependency')
        : 'Risk'
      return {
        item,
        owner,
        project,
        upstream,
        source,
        dependency,
        relation,
        open,
        severity,
        overdue,
        followUps,
        review,
      }
    })
}
export type RiskRow = ReturnType<typeof riskRegister>[number]

export function escalation({ severity, open }: RiskRow) {
  return open ? exposure[exposure.indexOf(severity) + 1] : undefined
}

export function followUp(item: RecordItem, review = false): Partial<RecordItem> {
  return {
    sourceId: item.id,
    projectId: item.projectId,
    owner: item.owner,
    people: item.people,
    ...(review ? { category: reviewCategory, title: ('Review ' + item.title).slice(0, 500) } : {}),
  }
}

export function dependencyGroups(rows: RiskRow[]) {
  const groups = new Map<string, RiskRow[]>()
  for (const row of rows) {
    if (!row.dependency) continue
    const key = row.item.projectId || row.item.id
    const edges = groups.get(key) ?? []
    edges.push(row)
    groups.set(key, edges)
  }
  return Array.from(groups, ([key, edges]) => ({ key, edges, project: edges[0].project }))
}
