import { dateKey, moveDay } from '../../design-system/dates.ts'
import type { RecordItem } from '../../workspace.ts'
import { unresolved } from '../delivery/domain.ts'
import { active, openTasks } from './domain.ts'

export function contributorWork(items: RecordItem[], today: string) {
  const tasks = items.filter((r) => r.kind === 'issue' && r.status !== 'Canceled')
  const queue = openTasks(tasks, today)
  const first = moveDay(today, -6)
  const completed = tasks
    .filter((r) => {
      if (r.status !== 'Completed' || !r.completedAt) return false
      const day = dateKey(new Date(r.completedAt))
      return first <= day && day <= today
    })
    .sort((a, b) => b.completedAt! - a.completedAt!)

  const totals = new Map<string, { done: number; total: number }>()
  for (const task of tasks) {
    if (!task.projectId) continue
    const count = totals.get(task.projectId) ?? { done: 0, total: 0 }
    count.total++
    if (task.status === 'Completed') count.done++
    totals.set(task.projectId, count)
  }
  const projects = items
    .filter((project) => project.kind === 'project' && active(project))
    .map((project) => ({ project, ...(totals.get(project.id) ?? { done: 0, total: 0 }) }))
    .sort((a, b) => b.total - b.done - (a.total - a.done))

  const commitments = items
    .filter((r) => r.kind === 'commitment' && active(r))
    .sort((a, b) => (a.target || '9999').localeCompare(b.target || '9999'))
  const currentProjects = new Set(queue.map(({ r }) => r.projectId).filter(Boolean))
  const risks = items.filter((r) => currentProjects.has(r.projectId) && unresolved(r, items))
  return { queue, completed, projects, commitments, risks }
}

export type ContributorWork = ReturnType<typeof contributorWork>

export function standupDraft(work: ContributorWork, today: string) {
  const yesterday = moveDay(today, -1)
  const done = work.completed.filter((r) => dateKey(new Date(r.completedAt!)) >= yesterday)
  const plan = work.queue
    .map(({ r }) => r)
    .filter((r) => r.status === 'In Progress' || r.focusDate === today || (r.target && r.target <= today))
  const due = work.commitments.filter((r) => r.target && r.target <= today)
  const section = (heading: string, rows: RecordItem[]) => {
    const lines = rows.map((r) => '- ' + r.title.replace(/\s+/g, ' ').replace(/[\\`*_{}[\]<>~]/g, '\\$&'))
    return ['## ' + heading, '', ...lines].join('\n')
  }
  return {
    title: 'Standup · ' + today,
    body: [
      section('Completed since yesterday', done),
      section('In progress or due', [...plan, ...due]),
      section('Project risks to review', work.risks),
    ].join('\n\n'),
  }
}
