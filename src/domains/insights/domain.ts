import type { RecordItem } from '../../workspace.ts'
export function validate(item: RecordItem, _items: RecordItem[]) {
  if (item.kind === 'metric') {
    if (!Number.isFinite(item.value)) throw Error('Enter a numeric metric reading.')
    if (item.goal != null && !Number.isFinite(item.goal))
      throw Error('Enter a numeric goal or leave it blank.')
  }
  if (item.kind === 'pulse') {
    if (!item.start) throw Error('Enter a check-in date.')
    if (!Number.isInteger(item.value) || item.value! < 1 || item.value! > 5)
      throw Error('Choose a rating between 1 and 5.')
  }
}

export { teamHealth, telemetry, completedIn } from './activity.ts'
export { weeklyReport, weeklyReview } from './report.ts'
