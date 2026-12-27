import { draftItem, type RecordItem } from '../../workspace.ts'
import { validate } from '../validate.ts'

export type ProjectPlan = { project: RecordItem; milestones: RecordItem[]; dependencies: string[] }
export function milestone(project: RecordItem): RecordItem {
  return { ...draftItem('issue', project.team, project.id), labels: ['Milestone'], status: 'Planned' }
}

// All rows are checked against the same revision and published as one snapshot.
export function projectRecords(plan: ProjectPlan, existing: RecordItem[], now = Date.now()) {
  const { project, milestones, dependencies } = plan
  if (project.kind !== 'project' || existing.some((i) => i.id === project.id))
    throw Error('This project already exists. Reload to check the saved project.')
  const linked = [...new Set(dependencies)].map((id) => {
    const upstream = existing.find((i) => i.id === id && i.kind === 'project')
    if (!upstream) throw Error('Choose an existing upstream project.')
    return {
      ...draftItem('risk', project.team, project.id),
      category: 'Dependency',
      health: 'Low',
      sourceId: id,
      title: 'Depends on ' + upstream.title,
      status: 'Planned' as const,
    }
  })
  const rows = [
    project,
    ...milestones.map((m) => ({
      ...m,
      kind: 'issue' as const,
      projectId: project.id,
      team: project.team,
      labels: ['Milestone'],
    })),
    ...linked,
  ].map((item) => {
    const title = item.title.trim()
    if (!title || title.length > 500) throw Error('Enter a name between 1 and 500 characters.')
    return { ...item, title, updated: now, ...(item.status === 'Completed' ? { completedAt: now } : {}) }
  })
  const all = [...existing, ...rows]
  for (const row of rows) validate(row, all)
  return rows
}
