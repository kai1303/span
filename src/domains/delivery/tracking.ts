import type { RecordItem } from '../../workspace.ts'
import type { Review } from './review.ts'

export function progressHistory(review: Review, today: string) {
  // Updates are newest first. Preserve the latest captured point on each past day.
  const history = new Map<string, { date: string; done: number; scope: number }>()
  for (const note of review.updates) {
    if (
      !note.start ||
      note.start >= today ||
      note.unit !== 'tasks' ||
      note.value == null ||
      note.goal == null ||
      history.has(note.start)
    )
      continue
    history.set(note.start, { date: note.start, done: note.value, scope: note.goal })
  }
  history.set(today, { date: today, done: review.complete, scope: review.total })
  return [...history.values()].sort((a, b) => a.date.localeCompare(b.date))
}

export function projectMilestones(projectId: string, items: RecordItem[]) {
  const tasks = items.filter(
    (i) => i.kind === 'issue' && i.projectId === projectId && i.status !== 'Canceled',
  )
  return tasks
    .filter(isMilestone)
    .sort((a, b) => (a.target || 'z').localeCompare(b.target || 'z'))
    .map((task) => {
      const children = tasks.filter((i) => i.sourceId === task.id)
      return {
        id: task.id,
        title: task.title,
        target: task.target,
        done: task.status === 'Completed',
        total: children.length,
        completed: children.filter((c) => c.status === 'Completed').length,
      }
    })
}
export function isMilestone(item: RecordItem) {
  return item.kind === 'issue' && !!item.labels?.some((label) => label.toLowerCase() === 'milestone')
}
