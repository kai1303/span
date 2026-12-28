import { memberPath } from '../memberRoutes.ts'
import type { RecordItem } from '../../../workspace.ts'
import { dateKey } from '../../../design-system/dates.ts'
import { active } from '../../workspace/domain.ts'
import { growthType, isOneOnOne } from '../domain.ts'

export const tabs = ['Overview', 'Feedback', 'Reviews'] as const
export type GrowthTab = (typeof tabs)[number]

export function growthPath(id: string, tab: GrowthTab = 'Overview') {
  return memberPath(id, tab === 'Overview' ? 'Growth' : tab)
}
export function entryTab(item: RecordItem): GrowthTab {
  const type = growthType(item)
  if (type === 'Growth goal') return 'Overview'
  return type === 'Performance review' ? 'Reviews' : 'Feedback'
}

export function entryDate(r: RecordItem) {
  return r.start || (r.updated ? dateKey(new Date(r.updated)) : '')
}
export function growthDirectory(items: RecordItem[], personId?: string, section?: string) {
  const team = items.filter((r) => r.kind === 'person').sort((a, b) => a.title.localeCompare(b.title))
  const counts = new Map<string, number>()
  const notes = items.filter((r) => r.kind === 'growth' && r.people?.length === 1)
  for (const note of notes) {
    const id = note.people![0]
    if (active(note) && growthType(note) === 'Growth goal') counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  const person = personId
    ? team.find((p) => p.id === personId)
    : (team.find((p) => counts.has(p.id)) ?? team[0])
  const rows = notes
    .filter((r) => r.people![0] === person?.id)
    .sort((a, b) => entryDate(b).localeCompare(entryDate(a)) || b.updated - a.updated)
  const goals = rows.filter((r) => entryTab(r) === 'Overview')
  const feedback = rows.filter((r) => entryTab(r) === 'Feedback')
  const reviews = rows.filter((r) => entryTab(r) === 'Reviews')
  const byDue = (a: RecordItem, b: RecordItem) => (a.target || '9999').localeCompare(b.target || '9999')
  const tab = tabs.find((t) => t.toLowerCase() === section) ?? 'Overview'
  return {
    team,
    counts,
    person,
    tab,
    feedback,
    goals: goals.filter(active).sort(byDue),
    pastGoals: goals.filter((r) => !active(r)),
    reviews: reviews.filter(active).sort(byDue),
    pastReviews: reviews.filter((r) => !active(r)),
  }
}

export type GrowthDirectory = ReturnType<typeof growthDirectory>

export function evidenceFor(items: RecordItem[], entry: RecordItem) {
  const id = entry.people?.[0]
  if (!id) return []
  return items
    .filter((r) => {
      if (r.id === entry.id || r.status === 'Canceled') return false
      const linked = r.people?.includes(id)
      if (r.kind === 'growth') return linked && growthType(r) !== 'Performance review'
      if (r.kind === 'delegation' || r.kind === 'service') return r.owner === id
      if (isOneOnOne(r)) return linked
      if (r.kind === 'project') return linked || r.owner === id
      return (r.kind === 'issue' || r.kind === 'commitment') && (r.owner ? r.owner === id : linked)
    })
    .sort((a, b) => b.updated - a.updated)
}
