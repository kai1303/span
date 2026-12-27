import type { RecordItem } from '../../workspace.ts'
import { prepareConversation } from '../people/domain.ts'
import { commitmentsFor, engagement } from './domain.ts'

const labels = { all: 'All', attention: 'Needs attention', overdue: 'Overdue', today: 'Due today' }
type Scope = keyof typeof labels
export type Filters = { scope: Scope; query: string; group: string }
export const initial: Filters = { scope: 'all', query: '', group: '' }

export function stakeholderDirectory(items: RecordItem[], today: string, now: Date) {
  const people = items.filter((r) => r.kind === 'stakeholder').sort((a, b) => a.title.localeCompare(b.title))
  const links = new Map(people.map((person) => [person.id, [] as RecordItem[]]))
  const titles = new Map(items.map((r) => [r.id, r.title]))
  for (const item of items) {
    for (const id of new Set([item.owner, ...(item.people ?? [])])) {
      if (id) links.get(id)?.push(item)
    }
  }
  const details = new Map(
    people.map((person) => {
      const linked = links.get(person.id) ?? []
      const { overdue, dueToday, open } = commitmentsFor(linked, person.id, today)
      const { next } = prepareConversation(linked, person.id, now)
      const group = engagement(person.power, person.interest) ?? 'Unassessed'
      const refs = [
        person.projectId,
        person.owner,
        person.sourceId,
        person.objectiveId,
        ...(person.people ?? []),
      ]
      const search = [
        person.title,
        person.role,
        person.communication,
        person.body,
        person.category,
        person.health,
        group,
        ...refs.map((id) => id && titles.get(id)),
        ...open.flatMap((r) => [r.title, titles.get(r.projectId)]),
      ]
        .join(' ')
        .toLowerCase()
      return [person.id, { group, search, overdue, dueToday, next }]
    }),
  )
  return { people, details }
}

export type Directory = ReturnType<typeof stakeholderDirectory>

export function filterStakeholders({ people, details }: Directory, filters: Filters) {
  const query = filters.query.trim().toLowerCase()
  const matches = people.filter((person) => {
    const row = details.get(person.id)!
    return (!filters.group || filters.group === row.group) && row.search.includes(query)
  })
  function inScope(person: RecordItem, scope: Scope) {
    const { overdue, dueToday } = details.get(person.id)!
    switch (scope) {
      case 'all':
        return true
      case 'overdue':
        return overdue.length > 0
      case 'today':
        return dueToday.length > 0
      case 'attention':
        return overdue.length + dueToday.length > 0
    }
  }
  const tabs = (Object.keys(labels) as Scope[]).map((key) => ({
    key,
    label: labels[key],
    count: matches.filter((person) => inScope(person, key)).length,
  }))
  return { tabs, visible: matches.filter((person) => inScope(person, filters.scope)) }
}
