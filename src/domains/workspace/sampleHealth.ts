import { draftItem, type RecordItem } from '../../workspace.ts'
import { moveDay, parseDay } from '../../design-system/dates.ts'

// Ephemeral, opt-in example activity. Never use this for the live roster or for scheduling.
export function sampleHealth(items: RecordItem[], today: string) {
  const person = items.find((i) => i.kind === 'person')
  const projects = items.filter((i) => i.kind === 'project')
  const samples: RecordItem[] = []
  const categories = ['Morale', 'Workload', 'Clarity']
  const topics = [
    'Sprint retrospective',
    'Release readiness',
    'Planning sync',
    'On-call handoff',
    'Team check-in',
  ]
  for (let n = 1; n <= 84; n++) {
    const start = moveDay(today, -n)
    const day = parseDay(start).getDay()
    if (!day || day === 6) continue
    const count = Math.floor(5 * Math.abs((Math.sin(n * 137.5) * 7919) % 1))
    for (let k = 0; k < Math.min(count, 3); k++) {
      const category = categories[(n + k) % 3]
      const value = Math.min(
        5,
        Math.max(1, Math.round(3.2 + Math.sin(n / 8 + k) + Math.cos(n * 2 + k) + 0.5 - n / 100)),
      )
      samples.push({
        ...draftItem('pulse', false, projects[(n + k) % (projects.length + 1)]?.id),
        id: 'preview-pulse-' + n + '-' + k,
        start,
        category,
        value,
        title: topics[(n + k) % topics.length],
      })
    }
    if (person && day === 3)
      samples.push({
        ...draftItem('meeting'),
        id: 'preview-meeting-' + n,
        start,
        time: '11:00',
        minutes: 30,
        status: 'Completed',
        category: '1:1',
        people: [person.id],
        title: '1:1 with ' + person.title,
      })
  }
  return samples
}
