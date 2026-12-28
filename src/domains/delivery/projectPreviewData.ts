import type { RecordItem } from '../../workspace.ts'
import { active, assessment, exposure } from './domain.ts'

const byDate = (a: RecordItem, b: RecordItem) =>
  (a.target || '9999').localeCompare(b.target || '9999') || a.title.localeCompare(b.title)

const severity = (risk: RecordItem) => exposure.findIndex((level) => level === (risk.health || 'Medium'))

export function projectPreview(project: RecordItem, items: RecordItem[], today: string) {
  const { health, signals, risks, complete, total } = assessment(project, items, today)
  const linked = items.filter((item) => item.projectId === project.id && active(item))
  const tasks = linked.filter((item) => item.kind === 'issue').sort(byDate)
  risks.sort((a, b) => severity(b) - severity(a) || byDate(a, b))
  const milestones = linked.filter((item) => item.kind === 'decision' || item.kind === 'commitment')
  const deadlines = [project, ...milestones, ...risks, ...tasks]
    .filter((item) => active(item) && item.target && item.target >= today)
    .sort(byDate)
  return { health, signal: signals[0], complete, total, tasks, risks, deadlines }
}
