import { moveDay, parseDay } from '../design-system/dates.ts'
import type { Dimension } from '../design-system/viewModel.ts'
import type { Kind, RecordItem, Stage } from '../workspace.ts'
import { hasWorkflow } from './filters.ts'

export function dueBucket(target: string, today: string) {
  if (!target) return ''
  if (target < today) return 'Overdue'
  const end = moveDay(today, (7 - parseDay(today).getDay()) % 7)
  return target <= end ? 'This week' : target <= moveDay(end, 7) ? 'Next week' : 'Later'
}
export function recordFields(kind: Kind, items: RecordItem[], today: string) {
  const index = new Map(items.map((item) => [item.id, item.title]))
  const name = (id: string) => index.get(id) ?? id
  const fields: Dimension<RecordItem>[] = []
  if (hasWorkflow(kind)) fields.push({ label: 'Status', read: (r) => r.status })
  if (kind === 'issue') fields.push({ label: 'Priority', read: (r) => r.priority ?? '' })
  if (['issue', 'commitment', 'strategy', 'decision', 'objective', 'risk'].includes(kind))
    fields.push({ label: 'Owner', read: (r) => r.owner ?? '', name })
  if (!['person', 'stakeholder', 'objective', 'project'].includes(kind))
    fields.push({ label: 'Project', read: (r) => r.projectId, name })
  if (hasWorkflow(kind))
    fields.push(
      { label: 'Due', read: (r) => dueBucket(r.target, today) },
      { label: 'Target date', read: (r) => r.target },
    )
  fields.push(
    { label: 'Labels', read: (r) => r.labels ?? [], multiple: true },
    { label: 'Pinned', read: (r) => (r.pinned ? 'Yes' : 'No') },
    { label: 'Title', read: (r) => r.title },
  )
  return fields
}
export function groupPreset(field: string, value: string, today: string): Partial<RecordItem> {
  switch (field) {
    case 'Status':
      return { status: value as Stage }
    case 'Owner':
      return { owner: value || undefined }
    case 'Priority':
      return { priority: (value || undefined) as RecordItem['priority'] }
    case 'Project':
      return { projectId: value }
    case 'Pinned':
      return { pinned: value === 'Yes' }
    case 'Target date':
      return { target: value }
    case 'Due':
      return {
        target: !value
          ? ''
          : moveDay(
              today,
              value === 'Overdue' ? -1 : value === 'This week' ? 0 : value === 'Next week' ? 7 : 14,
            ),
      }
    default:
      return {}
  }
}
