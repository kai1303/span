import { moveDay } from '../../design-system/dates.ts'
import type { Meeting } from '../../design-system/home/schedule.ts'
import { names, type RecordItem } from '../../workspace.ts'
export const active = (r: RecordItem) => r.status !== 'Completed' && r.status !== 'Canceled'
export function related(a: RecordItem, b: RecordItem) {
  const links = (r: RecordItem) => [r.projectId, r.owner, r.objectiveId, r.sourceId, ...(r.people ?? [])]
  return a.id !== b.id && (links(a).includes(b.id) || links(b).includes(a.id))
}
export function attention(items: RecordItem[], today: string) {
  return items
    .filter(active)
    .flatMap((r) => {
      if (r.kind === 'meeting' && r.start === today && r.category === '1:1' && !r.body.trim())
        return [{ r, rank: 3, label: 'Prepare 1:1' }]
      if (r.kind === 'risk' && ['High', 'Critical'].includes(r.health ?? ''))
        return [{ r, rank: 1, label: r.health + ' priority' }]
      if (r.target && r.target < today) return [{ r, rank: 0, label: 'Overdue' }]
      if (r.kind === 'decision') return [{ r, rank: 2, label: 'Decision needed' }]
      if (r.target && r.target <= moveDay(today, 2))
        return [{ r, rank: 4, label: r.target === today ? 'Due today' : 'Due soon' }]
      return []
    })
    .sort((a, b) => a.rank - b.rank || a.r.target.localeCompare(b.r.target))
}
export function schedule(items: RecordItem[]): Meeting[] {
  return items.flatMap((r): Meeting[] => {
    if (r.status === 'Canceled') return []
    if (r.kind === 'issue' && r.focusDate && r.focusTime && active(r))
      return [
        {
          id: r.id,
          title: r.title,
          date: r.focusDate,
          time: r.focusTime,
          durationMinutes: r.minutes ?? 30,
          detail: 'Focus time',
          tone: 'mint',
        },
      ]
    if (r.kind !== 'meeting' || !r.time || !r.start) return []
    return [
      {
        id: r.id,
        title: r.title,
        date: r.start,
        time: r.time,
        durationMinutes: r.minutes ?? 30,
        detail: r.category || names.meeting,
        tone: r.category === '1:1' ? 'mint' : r.category === 'Review' ? 'amber' : 'violet',
      },
    ]
  })
}
