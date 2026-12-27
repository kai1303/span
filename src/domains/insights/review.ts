import type { RecordItem } from '../../workspace.ts'
import { moveDay } from '../../design-system/dates.ts'
import { active, assessment, unresolved } from '../delivery/domain.ts'
import { completedIn } from './activity.ts'
import { reportable } from './privacy.ts'

export function review(items: RecordItem[], today: string, days: number, to = today) {
  const safe = reportable(items)
  const from = moveDay(to, 1 - days),
    until = moveDay(today, 7)
  const done = completedIn(safe, from, to).filter((i) =>
    ['issue', 'decision', 'commitment', 'project'].includes(i.kind),
  )
  const pending = safe.filter(active).sort((a, b) => (a.target || '9999').localeCompare(b.target || '9999'))
  const risks = pending.filter((i) => unresolved(i, safe))
  const decisions = pending.filter((i) => i.kind === 'decision')
  const due = pending.filter(
    (i) => ['issue', 'project', 'commitment'].includes(i.kind) && i.target && i.target <= until,
  )
  const projects = pending
    .filter((i) => i.kind === 'project')
    .map((row) => ({ row, ...assessment(row, safe, today) }))
  const flagged = new Set([...risks, ...decisions, ...due.filter((i) => i.target < today)])
  const attention = pending.filter((i) => flagged.has(i))
  const metrics = safe.filter((i) => i.kind === 'metric' && i.status !== 'Canceled' && i.value != null)
  const objectives = safe.filter((i) => i.kind === 'objective' && i.status !== 'Canceled')
  return { from, until, done, risks, decisions, due, projects, attention, metrics, objectives }
}

export function ownerNames(items: RecordItem[]) {
  return new Map(
    items.filter((r) => r.kind === 'person' || r.kind === 'stakeholder').map((r) => [r.id, r.title]),
  )
}
