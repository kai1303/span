import type { RecordItem } from '../../workspace.ts'
import { active, healthLevels, type ProjectHealth } from './policy.ts'
export * from './policy.ts'
export { validate } from './validate.ts'
export { roadmap } from './roadmap.ts'
export function unresolved(item: RecordItem, items: RecordItem[]) {
  if (item.kind !== 'risk' || !active(item)) return false
  if (item.category !== 'Dependency' || !item.sourceId) return true
  return !items.some((p) => p.kind === 'project' && p.id === item.sourceId && p.status === 'Completed')
}

type Signal = { level: ProjectHealth; subject: RecordItem; reason: string }

// Walk open dependencies so a missed launch also affects downstream delivery.
// The visited set protects imported data created before cycle validation.
function upstreamBlocked(upstream: RecordItem, items: RecordItem[], today: string) {
  const visited = new Set<string>()
  const pending = [upstream]
  while (pending.length) {
    const project = pending.pop()!
    if (visited.has(project.id) || project.status === 'Completed') continue
    visited.add(project.id)
    if (
      project.status === 'Canceled' ||
      project.health === 'Off track' ||
      (project.target && project.target < today)
    )
      return true
    for (const link of items) {
      if (link.projectId !== project.id || !active(link)) continue
      if (link.kind === 'commitment' && link.target && link.target < today) return true
      if (!unresolved(link, items)) continue
      if (link.health === 'Critical' || (link.health === 'High' && link.target && link.target < today))
        return true
      if (link.category === 'Dependency' && link.sourceId) {
        const source = items.find((p) => p.kind === 'project' && p.id === link.sourceId)
        if (source) pending.push(source)
      }
    }
  }
  return false
}

/** A lead's own assessment can raise concern but cannot hide a missed commitment. */
export function assessment(project: RecordItem, items: RecordItem[], today: string) {
  const linked = items.filter((i) => i.projectId === project.id)
  const tasks = linked.filter((i) => i.kind === 'issue' && i.status !== 'Canceled')
  const complete = tasks.filter((i) => i.status === 'Completed').length
  const risks = linked.filter((i) => unresolved(i, items))
  const signals: Signal[] = []
  if (active(project)) {
    if (project.health === 'At risk' || project.health === 'Off track')
      signals.push({ level: project.health, subject: project, reason: 'Lead assessment' })
    if (project.target && project.target < today)
      signals.push({ level: 'Off track', subject: project, reason: 'Project target missed' })
    for (const risk of risks) {
      const upstream =
        risk.category === 'Dependency' &&
        risk.sourceId &&
        items.find((i) => i.kind === 'project' && i.id === risk.sourceId)
      const blocked = upstream && upstreamBlocked(upstream, items, today)
      const overdue = risk.target && risk.target < today
      if (blocked || overdue || risk.health !== 'Low') {
        const level =
          blocked || risk.health === 'Critical' || (overdue && risk.health === 'High')
            ? 'Off track'
            : 'At risk'
        const reason = blocked
          ? 'Upstream delivery blocked'
          : overdue
            ? 'Review overdue'
            : (risk.health || 'Medium') + ' ' + (risk.category || 'Risk').toLowerCase()
        signals.push({ level, subject: risk, reason })
      }
    }
    for (const r of linked) {
      if (!active(r) || !r.target || r.target >= today) continue
      if (r.kind === 'commitment')
        signals.push({ level: 'Off track', subject: r, reason: 'Commitment overdue' })
      if (r.kind === 'issue' || r.kind === 'decision')
        signals.push({
          level: 'At risk',
          subject: r,
          reason: r.kind === 'issue' ? 'Task overdue' : 'Decision overdue',
        })
    }
  }
  signals.sort((a, b) => healthLevels.indexOf(b.level) - healthLevels.indexOf(a.level))
  return { health: signals[0]?.level ?? 'On track', signals, risks, total: tasks.length, complete }
}

export function projectHealth(project: RecordItem, items: RecordItem[], today: string): ProjectHealth {
  return assessment(project, items, today).health
}
