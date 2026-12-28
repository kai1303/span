import { dateKey } from '../../../design-system/dates.ts'
import { sankeyLayout, type FourStagePath } from '../../../design-system/home/sankey.ts'
import type { RecordItem } from '../../../workspace.ts'
import { investment, investmentFlow } from '../../insights/investment.ts'
import { reportable } from '../../insights/privacy.ts'
import { inRange, type Range } from './contributions.ts'

export function contributionFlow(items: RecordItem[], period: Range) {
  const people = new Map(items.filter((r) => r.kind === 'person').map((r) => [r.id, r.title]))
  const safe = reportable(items)
  const owners = new Map<string, string>()
  const rows = safe.filter((r) => {
    if (
      r.kind !== 'issue' ||
      r.status !== 'Completed' ||
      !r.completedAt ||
      !inRange(dateKey(new Date(r.completedAt)), period)
    )
      return false
    const owner = r.owner || (r.people?.length === 1 && r.people[0])
    if (!owner || !people.has(owner)) return false
    owners.set(r.id, owner)
    return true
  })
  const paths = investmentFlow(
    investment(rows, [], safe),
    safe.filter((r) => r.kind === 'project'),
  ).map(({ id, steps }): FourStagePath => {
    const owner = owners.get(id)!
    return { id, steps: [{ id: owner, label: people.get(owner)! }, ...steps] }
  })
  const projects = new Map(safe.filter((r) => r.kind === 'project').map((r) => [r.id, r.title]))
  const byProject = new Map<string, { key: string; title: string; members: Set<string>; ids: string[] }>()
  for (const task of rows) {
    const key = projects.has(task.projectId) ? task.projectId : ''
    const group = byProject.get(key) ?? {
      key,
      title: projects.get(key) ?? 'No project',
      members: new Set<string>(),
      ids: [],
    }
    group.ids.push(task.id)
    group.members.add(owners.get(task.id)!)
    byProject.set(key, group)
  }
  const breakdown = [...byProject.values()]
    .map((g) => ({
      ...g,
      key: 'project:' + g.key,
      label: g.title,
      contributors: [...g.members].map((id) => people.get(id)!).sort(),
    }))
    .sort((a, b) => b.ids.length - a.ids.length || a.label.localeCompare(b.label))
  return { layout: sankeyLayout(paths), rows, breakdown }
}
