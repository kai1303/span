import type { CalendarEntry, Participant } from '../../design-system/EventDetailPanel'
import { draftItem, type RecordItem } from '../../workspace.ts'
import { schedule } from './domain.ts'
import { readAgenda, meetingBody, type Topic } from '../people/meetingNotes.ts'

export type GoogleDetails = {
  description?: string
  location?: string
  organizer?: string
  attendees?: Participant[]
  original?: string
  conference?: string
  series?: string
  recurrence?: string[]
}
// Provider HTML stays text. Never attach provider markup or load inline images.
export function plainDescription(raw = '') {
  return raw
    .replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, '')
    .replace(/<\/?(?:br|p|div|li|tr)\b[^>]*>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(
      /&(amp|lt|gt|quot|nbsp|#39);/g,
      (_, k: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'" })[k] ?? '',
    )
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
export function recurrenceLabel(rules: string[] = [], series?: string) {
  const rule = rules.find((r) => r.startsWith('RRULE:'))
  if (!rule) return series ? 'Recurring meeting' : undefined
  const fields = Object.fromEntries(
    rule
      .slice(6)
      .split(';')
      .map((part) => part.split('=')),
  )
  const unit: Record<string, string> = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }
  const name = unit[fields.FREQ]
  if (!name) return 'Recurring meeting'
  const count = Number(fields.INTERVAL) || 1
  const days: Record<string, string> = {
    MO: 'Mon',
    TU: 'Tue',
    WE: 'Wed',
    TH: 'Thu',
    FR: 'Fri',
    SA: 'Sat',
    SU: 'Sun',
  }
  const week = fields.BYDAY?.split(',')
    .map((d: string) => days[d])
    .filter(Boolean)
  return (
    'Every ' +
    (count === 1 ? name : count + ' ' + name + 's') +
    (week?.length && name === 'week' ? ' · ' + week.join(', ') : '')
  )
}
export function localEntries(items: RecordItem[]): CalendarEntry[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  return schedule(items).map((m) => {
    const item = byId.get(m.id)!
    const participants = (item.people ?? [])
      .map((id) => byId.get(id))
      .flatMap((p) => (p ? [{ name: p.title }] : []))
    const series =
      item.category === '1:1' && item.people?.length === 1 ? 'local:one:' + item.people[0] : undefined
    return {
      ...m,
      participants,
      series,
      recurrence: item.cadence,
      contextId: m.id,
      location: item.location,
      joinUrl: item.joinUrl,
    }
  })
}
export function previousMeetings(event: CalendarEntry, all: CalendarEntry[]) {
  if (!event.series) return []
  const seen = new Set<string>()
  const key = (r: CalendarEntry) =>
    r.startsAt
      ? new Date(r.allDay ? r.startsAt + 'T00:00' : r.startsAt).getTime()
      : new Date(r.date + 'T' + r.time).getTime()
  return all
    .filter((r) => {
      if (event.series !== r.series || key(r) >= key(event)) return false
      const id = r.contextId ?? r.id
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })
    .sort((a, b) => key(b) - key(a))
}
export type Draft = { topics: Topic[]; notes: string; projectId: string }
export function initialDraft(item?: RecordItem): Draft {
  return { ...readAgenda(item?.body ?? ''), projectId: item?.projectId ?? '' }
}
export function contextRecord(event: CalendarEntry, item: RecordItem | undefined, draft: Draft): RecordItem {
  if (!event.contextId) throw Error('Refresh the calendar to get the event reference.')
  if (!item && !event.readOnly) throw Error('This meeting was removed.')
  const row = item ?? {
    ...draftItem('document'),
    id: event.contextId,
    title: (event.title + ' · ' + event.date).slice(0, 500),
    category: 'Meeting notes',
    start: event.date,
    status: 'Planned' as const,
  }
  return { ...row, body: meetingBody(draft.topics, draft.notes), projectId: draft.projectId }
}
export function followUp(title: string, context: RecordItem): RecordItem {
  return {
    ...draftItem('issue'),
    title,
    sourceId: context.id,
    projectId: context.projectId,
    status: 'Planned',
  }
}
