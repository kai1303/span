import type { RecordItem } from '../../../workspace.ts'
import { readAgenda, type Topic } from '../meetingNotes.ts'

export function goalState(goal: RecordItem) {
  const { topics, notes } = readAgenda(goal.body, 'Milestones')
  const done = topics.filter((t) => t.done).length
  const percent = topics.length ? Math.round((100 * done) / topics.length) : goal.value
  return { topics, notes, percent, done }
}
export function milestones(text: string, old: Topic[]) {
  const previous = [...old]
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((title) => {
      const i = previous.findIndex((t) => t.title === title)
      return i < 0 ? { title, done: false } : previous.splice(i, 1)[0]
    })
}
