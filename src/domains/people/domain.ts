import { validDeparture } from './offboarding/model.ts'
import { validateOnboarding } from './onboarding/model.ts'
import { validateDelegation } from './delegation/model.ts'
import { memberPath } from './memberRoutes.ts'
import type { RecordItem } from '../../workspace.ts'
import { moveDay, moveMonth } from '../../design-system/dates.ts'

export function isOneOnOne(item: RecordItem) {
  return item.kind === 'meeting' && item.category === '1:1'
}
export const growthCategories = ['Growth goal', 'Feedback', 'Recognition', 'Performance review'] as const
// Early workspaces saved dated goals before adding a note type.
export function growthType(item: RecordItem) {
  return item.category || (item.target ? 'Growth goal' : 'General')
}

export const noteTypes = [...growthCategories, 'Positive feedback', 'Constructive feedback'] as const

export const cadences = ['Weekly', 'Every two weeks', 'Monthly', 'As needed'] as const

const active = (item: RecordItem) => !['Completed', 'Canceled'].includes(item.status)
export const bySchedule = (a: RecordItem, b: RecordItem) =>
  (a.start + (a.time ?? '')).localeCompare(b.start + (b.time ?? ''))
const byDeadline = (a: RecordItem, b: RecordItem) =>
  (a.target || '9999').localeCompare(b.target || '9999') || b.updated - a.updated

export function endTime(item: RecordItem) {
  return new Date(item.start + 'T' + item.time).getTime() + (item.minutes ?? 0) * 60000
}

export function upcomingSession(item: RecordItem, now: Date) {
  return active(item) && endTime(item) > now.getTime()
}

export function prepareConversation(items: RecordItem[], personId: string, now: Date) {
  const linked = items.filter((r) => r.people?.includes(personId) || r.owner === personId)
  const sessions = linked.filter((s) => isOneOnOne(s) && s.people?.includes(personId)).sort(bySchedule)
  const meetings = new Set(sessions.map((s) => s.id))
  const previous = sessions.filter((s) => s.status === 'Completed').at(-1)
  const next = sessions.find((s) => upcomingSession(s, now))
  const open = linked.filter(active).sort(byDeadline)
  const actions = open.filter((r) => r.kind === 'issue' || r.kind === 'commitment')
  return {
    next,
    previous,
    actions,
    followUps: actions.filter((i) => i.sourceId && meetings.has(i.sourceId)),
    responsibilities: open.filter((r) => r.kind === 'delegation' && r.owner === personId),
    growth: open.filter((r) => r.kind === 'growth' && r.people?.includes(personId)),
  }
}

export function validate(item: RecordItem, items: RecordItem[]) {
  validateOnboarding(item, items)
  if (!validDeparture(item)) throw Error('Review the offboarding date, handover and access checks.')
  if (item.offboarding?.owner && !items.some((p) => p.kind === 'person' && p.id === item.offboarding?.owner))
    throw Error('Choose a Team member as the offboarding owner.')
  if (item.kind === 'delegation') return validateDelegation(item, items)
  if (!isOneOnOne(item) && item.kind !== 'growth') return
  const ids = item.people ?? []
  const participant = items.find((p) => p.id === ids[0])
  if (item.kind === 'growth') {
    if (ids.length !== 1 || participant?.kind !== 'person')
      throw Error('Link this growth note to one team member.')
  } else if (ids.length !== 1 || !participant || !['person', 'stakeholder'].includes(participant.kind)) {
    throw Error('Select one person for this 1:1.')
  }
}

export function suggestCheckIn(items: RecordItem[], person: RecordItem, today: string) {
  const meeting = prepareConversation(items, person.id, new Date(today + 'T00:00')).previous
  if (!meeting || !person.cadence || person.cadence === 'As needed') return today
  const suggested =
    person.cadence === 'Monthly'
      ? moveMonth(meeting.start, 1)
      : moveDay(meeting.start, person.cadence === 'Weekly' ? 7 : 14)
  return suggested > today ? suggested : today
}

export function preparationPath(personId: string) {
  return memberPath(personId, '1:1s')
}

// Context for a new 1:1, including tasks linked by source without a separate assignee.
export function meetingHistory(item: RecordItem, items: RecordItem[], now: Date) {
  if (!isOneOnOne(item) || item.people?.length !== 1) return
  const person = item.people[0]
  const cutoff = Math.min(+now, +new Date(item.start + 'T' + item.time))
  const previous = items
    .filter(
      (r) =>
        isOneOnOne(r) &&
        r.id !== item.id &&
        r.status !== 'Canceled' &&
        r.people?.length === 1 &&
        r.people[0] === person &&
        endTime(r) <= cutoff,
    )
    .sort(bySchedule)
  if (!previous.length) return
  const ids = new Set(previous.map((m) => m.id))
  const followUps = items
    .filter(
      (r) =>
        (r.kind === 'issue' || r.kind === 'commitment') && active(r) && r.sourceId && ids.has(r.sourceId),
    )
    .sort(byDeadline)
  return { meeting: previous.at(-1)!, followUps }
}
