import type { RecordItem } from '../../../workspace.ts'
import { isOpen } from './commitments.ts'

export function deadlineSchedule(
  rows: RecordItem[],
  today: string,
  selection?: { day: string; dates: string },
) {
  const dates = [...new Set(rows.map((item) => item.target).filter(Boolean))].sort()
  const key = dates.join(',')
  const first = rows.find((r) => r.target && isOpen(r))?.target || dates[0] || today
  const day = selection?.dates === key ? selection.day : first
  return {
    day,
    key,
    previous: dates.filter((date) => date < day).at(-1),
    next: dates.find((date) => date > day),
    due: rows.filter((r) => r.target === day),
    undated: rows.filter((r) => !r.target),
  }
}
