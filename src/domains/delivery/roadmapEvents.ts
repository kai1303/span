import type { RecordItem } from '../../workspace.ts'
import { isMilestone } from './tracking.ts'
import type { Review } from './review.ts'

export type RoadmapEvent = {
  id: string
  record: RecordItem
  label: 'Blocked by' | 'Blocks' | 'Decision' | 'Commitment' | 'Milestone'
  date: string
}

function milestoneLabel(item: RecordItem) {
  if (item.kind === 'decision') return 'Decision'
  if (item.kind === 'commitment') return 'Commitment'
  if (isMilestone(item)) return 'Milestone'
}

export function roadmapEvents(row: Review, items: RecordItem[]): RoadmapEvent[] {
  const events: RoadmapEvent[] = row.links.map(({ id, record, direction }) => ({
    id,
    record,
    label: direction === 'upstream' ? 'Blocked by' : 'Blocks',
    date: record.target || record.start,
  }))
  for (const item of items) {
    if (item.projectId !== row.project.id || item.status === 'Canceled' || !item.target) continue
    const label = milestoneLabel(item)
    if (label) events.push({ id: item.id, record: item, label, date: item.target })
  }
  return events.sort((a, b) => a.date.localeCompare(b.date))
}
