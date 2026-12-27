import { draftItem, type RecordItem } from '../../workspace.ts'
import { active, assessment, unresolved } from './domain.ts'

const category = 'Project update'

export function projectUpdate(
  project: RecordItem,
  text: string,
  day: string,
  snapshot?: Pick<Review, 'total' | 'complete' | 'health'>,
) {
  if (!text.trim()) throw Error('Enter an update.')
  return {
    ...draftItem('document', project.team, project.id),
    category,
    ...(snapshot && {
      unit: 'tasks',
      goal: snapshot.total,
      value: snapshot.complete,
      health: snapshot.health,
    }),
    title: project.title.slice(0, 480) + ' · ' + day,
    body: text.trim(),
    start: day,
    status: 'Completed' as const,
  }
}

export function dependencies(project: RecordItem, items: RecordItem[]) {
  if (!active(project)) return []
  return items.flatMap((link) => {
    if (
      link.category !== 'Dependency' ||
      (link.projectId !== project.id && link.sourceId !== project.id) ||
      !unresolved(link, items)
    )
      return []
    const upstream = link.projectId === project.id
    const other = items.find(
      (r) => r.kind === 'project' && r.id === (upstream ? link.sourceId : link.projectId),
    )
    if (!upstream && (!other || !active(other))) return []
    return [
      {
        id: link.id,
        direction: upstream ? ('upstream' as const) : ('downstream' as const),
        record: other ?? link,
      },
    ]
  })
}

export function reviewProject(project: RecordItem, items: RecordItem[], today: string) {
  const { health, total, complete, signals } = assessment(project, items, today)
  const links = dependencies(project, items)
  const updates = items
    .filter((r) => r.kind === 'document' && r.category === category && r.projectId === project.id)
    .sort((a, b) => b.updated - a.updated)
  return {
    project,
    health,
    complete,
    total,
    links,
    updates,
    reason: signals[0]?.reason,
    attention: active(project) && health !== 'On track',
    blocked: links.some((r) => r.direction === 'upstream'),
    missing: project.status === 'In Progress' && !updates.length,
    owner: items.find((r) => r.id === project.owner),
    objective: items.find((r) => r.id === project.objectiveId),
  }
}
export type Review = ReturnType<typeof reviewProject>
