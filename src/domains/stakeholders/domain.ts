import type { RecordItem } from '../../workspace.ts'

export const engagementMap = [
  { power: 'High', interest: 'High', label: 'Manage closely' },
  { power: 'High', interest: 'Low', label: 'Keep satisfied' },
  { power: 'Low', interest: 'High', label: 'Keep informed' },
  { power: 'Low', interest: 'Low', label: 'Monitor' },
] as const

export function engagement(power?: string, interest?: string) {
  return engagementMap.find((group) => group.power === power && group.interest === interest)?.label
}

export function pendingReview(items: RecordItem[], today: string) {
  const open = items
    .filter(
      (item) =>
        (item.kind === 'decision' || item.kind === 'commitment') &&
        item.status !== 'Completed' &&
        item.status !== 'Canceled',
    )
    .sort((a, b) => (a.target || '9999').localeCompare(b.target || '9999') || b.updated - a.updated)
  return {
    open,
    overdue: open.filter((r) => r.target && r.target < today),
    dueToday: open.filter((r) => r.target === today),
    withoutOwner: open.filter((r) => !r.owner),
  }
}

// The communication plan for each stakeholder follows from their influence and interest.
export function mapStakeholders(items: RecordItem[]) {
  const people = items.filter((r) => r.kind === 'stakeholder')
  const groups = engagementMap.map((group) => ({
    ...group,
    people: people.filter((r) => r.power === group.power && r.interest === group.interest),
  }))
  return { groups, unmapped: people.filter((r) => !engagement(r.power, r.interest)) }
}

export function commitmentsFor(items: RecordItem[], id: string, today: string) {
  return pendingReview(
    items.filter((item) => item.owner === id || item.people?.includes(id)),
    today,
  )
}

export function validate(item: RecordItem, items: RecordItem[]) {
  if (item.kind === 'stakeholder') {
    for (const rating of [item.interest, item.power]) {
      if (rating !== undefined && rating !== 'High' && rating !== 'Low')
        throw Error('Select high or low for power and interest.')
    }
  }
  if (item.kind !== 'decision' && item.kind !== 'commitment') return
  if (
    item.owner &&
    !items.some((r) => r.id === item.owner && (r.kind === 'person' || r.kind === 'stakeholder'))
  )
    throw Error('Choose an existing owner.')
  if (item.kind === 'decision' && item.status === 'Completed' && !item.rationale?.trim() && !item.body.trim())
    throw Error('Record the outcome in the notes or decision rationale.')
}
