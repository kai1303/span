import { filterRows } from '../../collections/filters.ts'
import type { RecordItem } from '../../workspace.ts'
import { active, healthLevels } from './policy.ts'
import { reviewProject, type Review } from './review.ts'

const reviewLabels = {
  all: 'All',
  attention: 'Needs attention',
  blocked: 'Blocked',
  missing: 'No update',
} as const
export type ReviewFilter = keyof typeof reviewLabels
const reviewKeys = Object.keys(reviewLabels) as ReviewFilter[]

function priority(row: Review) {
  return active(row.project) ? healthLevels.indexOf(row.health) : -1
}

export function rankedReviews(rows: RecordItem[], items: RecordItem[], today: string) {
  return rows.map((project) => reviewProject(project, items, today)).sort((a, b) => priority(b) - priority(a))
}

export function filterReviews(
  reviews: Review[],
  items: RecordItem[],
  query: string,
  status: string,
  health: string,
  filter: ReviewFilter,
) {
  const matches = new Set(
    filterRows(
      reviews.map((r) => r.project),
      items,
      query,
      status,
    ),
  )
  const scope = reviews.filter((r) => matches.has(r.project))
  const byHealth = scope.filter((r) => !health || (active(r.project) && r.health === health))
  const tabs = reviewKeys.map((key) => ({
    key,
    label: reviewLabels[key],
    count: key === 'all' ? byHealth.length : byHealth.filter((r) => r[key]).length,
  }))
  const inReview = (r: Review) => filter === 'all' || r[filter]
  const levels = healthLevels.map((level) => ({
    level,
    count: scope.filter((r) => inReview(r) && active(r.project) && r.health === level).length,
  }))
  return { tabs, levels, visible: byHealth.filter(inReview) }
}
