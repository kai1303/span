import type { RecordItem } from '../../workspace.ts'
import { moveDay, moveMonth } from '../../design-system/dates.ts'
import { teamRoster } from '../people/roster.ts'
import { isOneOnOne } from '../people/domain.ts'
import { active } from '../delivery/domain.ts'
import { teamHealth } from './activity.ts'

export function pulseTrends(items: RecordItem[], today: string, span = 30) {
  const from = moveDay(today, 1 - span)
  const prior = teamHealth(items, moveDay(today, -span), span)
  return teamHealth(items, today, span).map((signal, index) => {
    const days = new Map<string, number[]>()
    const rows = items.filter(
      (r) =>
        r.kind === 'pulse' &&
        r.status !== 'Canceled' &&
        r.start >= from &&
        r.start <= today &&
        Number.isFinite(r.value) &&
        (r.category || 'Morale') === signal.label,
    )
    for (const r of rows) {
      const values = days.get(r.start) ?? []
      values.push(r.value!)
      days.set(r.start, values)
    }
    const data = [...days]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({ date, value: v.reduce((sum, n) => sum + n, 0) / v.length }))
    const previous = prior[index].mean
    const delta =
      previous != null && signal.mean != null ? Number((signal.mean - previous).toFixed(1)) : undefined
    return { ...signal, rows, data, delta }
  })
}
export function coverage(items: RecordItem[], today: string, now: Date) {
  const last = new Map<string, string>()
  const sources = new Set<string>()
  const team = new Set(items.filter((i) => i.kind === 'person' && active(i)).map((i) => i.id))
  for (const r of items) {
    if (!isOneOnOne(r) && r.kind !== 'growth') continue
    if (!r.people?.some((id) => team.has(id))) continue
    sources.add(r.id)
    if (!isOneOnOne(r) || r.status !== 'Completed' || r.start > today) continue
    for (const id of r.people ?? []) if ((last.get(id) ?? '') < r.start) last.set(id, r.start)
  }
  const members = teamRoster(items, now)
    .filter((m) => active(m.person))
    .map(({ person, next, work }) => {
      const d = last.get(person.id)
      const cadence = person.cadence
      const due =
        !d || !cadence || cadence === 'As needed'
          ? undefined
          : cadence === 'Monthly'
            ? moveMonth(d, 1)
            : moveDay(d, cadence === 'Weekly' ? 7 : 14)
      const overdue = !!due && due < today
      return {
        person,
        next,
        last: d,
        due,
        work,
        overdue,
        late: work.filter((i) => i.target && i.target < today).length,
      }
    })
  const unassignedRows = items.filter(
    (r) => active(r) && ['issue', 'commitment'].includes(r.kind) && !r.owner && !r.people?.length,
  )
  const followUps = items.filter(
    (i) => active(i) && ['issue', 'commitment'].includes(i.kind) && sources.has(i.sourceId ?? ''),
  )
  return {
    members,
    unassigned: unassignedRows.length,
    unassignedRows,
    followUps,
    scheduled: members.filter((m) => m.next).length,
    overdue: members.filter((m) => m.overdue).length,
  }
}
