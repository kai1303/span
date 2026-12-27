import type { Dimension } from '../../design-system/viewModel.ts'
import type { Review } from './review.ts'
import { active } from './policy.ts'
import { dueBucket } from '../../collections/dimensions.ts'
export function reviewDimensions(rows: Review[], today: string): Dimension<Review>[] {
  const leads = new Map(rows.map((r) => [r.project.owner, r.owner?.title]))
  return [
    { label: 'Health', read: (r) => (active(r.project) ? r.health : r.project.status) },
    { label: 'Lead', read: (r) => r.project.owner ?? '', name: (id) => leads.get(id) ?? id },
    { label: 'Due', read: (r) => dueBucket(r.project.target, today) },
    { label: 'Target date', read: (r) => r.project.target },
    { label: 'Blocked', read: (r) => (r.blocked ? 'Yes' : 'No') },
    { label: 'Status', read: (r) => r.project.status },
    { label: 'Project', read: (r) => r.project.title },
    { label: 'Labels', multiple: true, read: (r) => r.project.labels ?? [] },
  ]
}
