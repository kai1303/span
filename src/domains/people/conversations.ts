import type { RecordItem } from '../../workspace.ts'
import { dateKey, moveDay } from '../../design-system/dates.ts'
import { clock, dayPlan } from '../../design-system/home/schedule.ts'
import { schedule } from '../workspace/domain.ts'
import { bySchedule, isOneOnOne, suggestCheckIn, upcomingSession } from './domain.ts'

export function conversations(items: RecordItem[], now: Date, personId?: string) {
  const people = items.filter((r) => r.kind === 'person' || r.kind === 'stakeholder')
  const byPerson = new Map(people.map((person) => [person.id, [] as RecordItem[]]))
  for (const item of items) {
    if (isOneOnOne(item) && item.people?.length === 1) byPerson.get(item.people[0])?.push(item)
  }
  const rows = people
    .map((person) => {
      const upcoming: RecordItem[] = []
      const history: RecordItem[] = []
      for (const session of byPerson.get(person.id)!.sort(bySchedule)) {
        if (upcomingSession(session, now)) upcoming.push(session)
        else history.push(session)
      }
      history.reverse()
      return { person, upcoming, history, next: upcoming.at(0) }
    })
    .sort((a, b) => {
      if (!!a.next !== !!b.next) return a.next ? -1 : 1
      const order = a.next && b.next ? bySchedule(a.next, b.next) : 0
      return order || a.person.title.localeCompare(b.person.title)
    })
  const team = rows.filter((r) => r.person.kind === 'person')
  const stakeholders = rows.filter((r) => r.person.kind === 'stakeholder')
  const selected = personId ? rows.find((r) => r.person.id === personId) : (team[0] ?? stakeholders[0])
  return { team, stakeholders, selected }
}

export type ConversationRow = ReturnType<typeof conversations>['team'][number]

export function newSession(items: RecordItem[], person: RecordItem, now: Date) {
  const today = dateKey(now)
  const calendar = schedule(items)
  let start = suggestCheckIn(items, person, today)
  const halfHour = 30 * 60000
  // Each full day consumes at least one booking. Skip past slots and occupied time.
  for (let i = 0; i <= calendar.length + 1; i++, start = moveDay(start, 1)) {
    const day = dayPlan(calendar, start)!
    let slot = Math.max(day.start, Math.ceil((now.getTime() + 1) / halfHour) * halfHour)
    for (const block of day.blocks) {
      if (slot + halfHour <= block.start) break
      slot = Math.max(slot, Math.ceil(block.end / halfHour) * halfHour)
    }
    if (slot + halfHour <= day.end)
      return {
        people: [person.id],
        title: '1:1 with ' + person.title,
        category: '1:1',
        start,
        time: clock(slot),
        minutes: 30,
        status: 'Planned' as const,
      }
  }
  return { category: '1:1', people: [person.id], start, title: '1:1 with ' + person.title }
}
