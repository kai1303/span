import type { RecordItem } from '../../workspace.ts'
import { memberOverview } from './roster.ts'
import { prepareConversation, growthType } from './domain.ts'

export function memberSnapshot(person: RecordItem, items: RecordItem[], now: Date) {
  const { owned, work, goals } = memberOverview(person, items)
  const { next, followUps, responsibilities } = prepareConversation(items, person.id, now)
  const activeGoals = goals.filter((g) => growthType(g) === 'Growth goal')
  const metrics = [
    { id: 'owned', label: 'Projects led', value: owned.length },
    { id: 'work', label: 'Active work', value: work.length },
    { id: 'followups', label: '1:1 follow-ups', value: followUps.length },
    { id: 'goals', label: 'Active goals', value: activeGoals.length },
  ]
  return { metrics, responsibilities, owned, work, followUps, next, activeGoals }
}
