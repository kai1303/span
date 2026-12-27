import type { RecordItem } from '../../../workspace.ts'
import type { RiskRow } from './riskReview.ts'

// Keep individual dependency records between projects. Parallel dependencies need separate review actions.
export function dependencyGraph(rows: RiskRow[]) {
  const projects = new Map<string, RecordItem>()
  const dependencies = rows.filter((r) => r.dependency)
  const edges: { from: string; to: string }[] = []
  for (const { item, upstream, project } of dependencies) {
    if (upstream?.kind === 'project') {
      projects.set(upstream.id, upstream)
      edges.push({ from: upstream.id, to: item.id })
    }
    if (project?.kind === 'project') {
      projects.set(project.id, project)
      edges.push({ from: item.id, to: project.id })
    }
  }
  return { dependencies, projects: [...projects.values()], edges }
}
