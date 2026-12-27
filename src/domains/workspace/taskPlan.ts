import { draftItem, type RecordItem } from '../../workspace.ts'
import { moveDay, moveMonth } from '../../design-system/dates.ts'
import { validate } from '../validate.ts'

export type Repeat = 'Daily' | 'Weekly' | 'Monthly'
export type TaskPlan = {
  task: RecordItem
  children: string[]
  repeat?: Repeat
  count: number
}

export function taskRecords(plan: TaskPlan, existing: RecordItem[], now = Date.now()) {
  const { task, children, repeat, count } = plan
  if (task.kind !== 'issue' || existing.some((row) => row.id === task.id))
    throw Error('Reopen the task form to create a new issue.')
  if (repeat && (!task.target || !Number.isInteger(count) || count < 2 || count > 52))
    throw Error('Choose a first due date and 2 to 52 occurrences.')
  if (repeat && task.attachments?.length) throw Error('Remove attachments before repeating this issue.')
  const titles = [task.title, ...children].map((title) => title.trim())
  if (titles.some((title) => !title || title.length > 500)) throw Error('Enter a title for each issue.')
  const rows: RecordItem[] = []
  const project = existing.find((r) => r.id === task.projectId && r.kind === 'project')
  for (let i = 0; i < (repeat ? count : 1); i++) {
    const target = !i
      ? task.target
      : repeat === 'Monthly'
        ? moveMonth(task.target, i)
        : moveDay(task.target, i * (repeat === 'Weekly' ? 7 : 1))
    const parent = {
      ...task,
      id: i ? crypto.randomUUID() : task.id,
      title: titles[0],
      target,
      team: project?.team ?? task.team,
      updated: now,
      ...(task.status === 'Completed' ? { completedAt: now } : {}),
    }
    if (i || task.status === 'Completed' || task.status === 'Canceled') {
      delete parent.focusDate
      delete parent.focusTime
    }
    rows.push(
      parent,
      ...titles.slice(1).map((title) => ({
        ...draftItem('issue', parent.team, parent.projectId),
        title,
        sourceId: parent.id,
        minutes: 30,
        updated: now,
      })),
    )
  }
  const all = [...existing, ...rows]
  for (const row of rows) validate(row, all)
  return rows
}
