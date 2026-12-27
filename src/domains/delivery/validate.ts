import type { RecordItem } from '../../workspace.ts'
import { active, healthLevels, exposure, riskTypes } from './policy.ts'
/** An active upstream dependency may not point back to its own project, even indirectly. */
export function validate(item: RecordItem, items: RecordItem[]) {
  if (item.kind !== 'project' && item.kind !== 'risk') return
  if (item.start && item.target && item.start > item.target)
    throw Error('Target must be on or after the start date.')
  if (item.kind === 'project') {
    if (item.health && !healthLevels.some((level) => level === item.health))
      throw Error('Choose a project health level.')
    return
  }
  if (item.health && !exposure.some((value) => value === item.health)) throw Error('Choose a risk severity.')
  if (item.category && !riskTypes.some((value) => value === item.category))
    throw Error('Choose Risk or Dependency.')
  const projects = items.filter((i) => i.kind === 'project')
  if (item.projectId && !projects.some((i) => i.id === item.projectId))
    throw Error('Choose an existing project or leave it unassigned.')
  if (item.category !== 'Dependency' || !item.sourceId) return
  if (!projects.some((i) => i.id === item.sourceId)) throw Error('Choose an existing upstream project.')
  if (!active(item) || !item.projectId) return
  const links = items.filter(
    (i) => i.kind === 'risk' && i.category === 'Dependency' && active(i) && i.id !== item.id,
  )
  const visited = new Set<string>()
  const pending = [item.sourceId]
  while (pending.length) {
    const id = pending.pop()!
    if (id === item.projectId)
      throw Error('This dependency would create a cycle. Choose another upstream project.')
    if (visited.has(id)) continue
    visited.add(id)
    for (const link of links) {
      if (link.projectId === id && link.sourceId) pending.push(link.sourceId)
    }
  }
}
