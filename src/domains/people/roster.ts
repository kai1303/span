import type { RecordItem } from '../../workspace.ts'
import { dateKey, moveDay } from '../../design-system/dates.ts'
import { active } from '../workspace/domain.ts'
import { prepareConversation } from './domain.ts'

export function assignedWork(r: RecordItem, id: string) {
  return (
    (r.kind === 'issue' || r.kind === 'commitment') && (r.owner ? r.owner === id : r.people?.includes(id))
  )
}

export function memberOverview(person: RecordItem, linked: RecordItem[]) {
  const owned = linked.filter((r) => r.kind === 'project' && r.owner === person.id && active(r))
  const work = linked.filter((r) => active(r) && assignedWork(r, person.id))
  const goals = linked.filter((r) => r.kind === 'growth' && active(r) && r.people?.includes(person.id))
  return { person, owned, work, goals }
}

export function teamRoster(items: RecordItem[], now: Date) {
  const people = items
    .filter((r) => r.kind === 'person' && !r.offboarding?.completed)
    .sort((a, b) => a.title.localeCompare(b.title))
  const byPerson = new Map(people.map((person) => [person.id, [] as RecordItem[]]))
  for (const item of items) {
    for (const id of new Set([item.owner, ...(item.people ?? [])])) {
      if (id) byPerson.get(id)?.push(item)
    }
  }
  const today = dateKey(now)
  const since = moveDay(today, -29)
  return people.map((person) => {
    const linked = byPerson.get(person.id)!
    const { next } = prepareConversation(linked, person.id, now)
    const overview = memberOverview(person, linked)
    const overdue = overview.work
      .filter((r) => r.target && r.target < today)
      .sort((a, b) => a.target.localeCompare(b.target))
    const done = linked
      .filter((r) => {
        if (!assignedWork(r, person.id) || r.status !== 'Completed' || !r.completedAt) return false
        const day = dateKey(new Date(r.completedAt))
        return day >= since && day <= today
      })
      .sort((a, b) => b.completedAt! - a.completedAt!)
    const timeOff = person.daysOff?.find((period) => period.end >= today)
    const offToday = !!timeOff && timeOff.start <= today
    return { ...overview, next, overdue, done, timeOff, offToday }
  })
}

export type Member = ReturnType<typeof teamRoster>[number]

export function matchesMember({ person, owned }: Member, query: string) {
  const term = query.toLowerCase().trim()
  return (
    !term ||
    [person.title, person.role, person.body, ...owned.map((r) => r.title)].some((text) =>
      text?.toLowerCase().includes(term),
    )
  )
}
