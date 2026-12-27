import { active } from '../domains/workspace/domain'
import { projectHealth } from '../domains/delivery/domain'
import type { RecordItem } from '../workspace'
export function detail(r: RecordItem, items: RecordItem[], today: string) {
  if (r.kind === 'project' && active(r)) return projectHealth(r, items, today)
  if (r.kind === 'risk') return [r.health || 'Medium', r.category || 'Risk'].join(' · ')
  if (r.kind === 'pulse')
    return [r.category || 'Morale', r.value == null ? 'Unrated' : r.value + '/5'].join(' · ')
  if (r.kind === 'meeting') return r.time
  if (r.kind === 'issue' && r.minutes) return r.minutes + ' min'
  if (r.value !== undefined) return [r.value.toLocaleString(), r.unit].filter(Boolean).join(' ')
  return r.role || r.category || r.health
}
export function shortDate(date: string, today: string) {
  if (!date) return ''
  if (date === today) return 'Today'
  return new Date(date + 'T12:00').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
  })
}
