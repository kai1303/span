import { dateKey, moveDay, parseDay } from '../../design-system/dates.ts'
import { draftItem, type RecordItem } from '../../workspace.ts'
import { eligibleOwner, type Plan } from './recommendations.ts'
import type { knowledgeMap } from './knowledgeMap.ts'

export type Choice = { selected: string; day: string; time: string }
export type Comparison = { id: string; title: string; connections: string[] }[]
export type Operation =
  | {
      kind: 'update'
      row: RecordItem
      patch: { target: string } | { owner: string } | { status: 'Canceled' }
    }
  | { kind: 'create'; row: RecordItem }
  | { kind: 'dismiss'; id: string }
  | { kind: 'compare' }

const duration = 15
function available(items: RecordItem[], day: string, time: string, now: Date) {
  const start = Date.parse(day + 'T' + time)
  if (!Number.isFinite(start) || start <= now.getTime()) return false
  return !items.some((r) => {
    if (r.status === 'Canceled' || r.status === 'Completed') return false
    const slot =
      r.kind === 'meeting' ? r.start + 'T' + r.time : r.focusDate && r.focusDate + 'T' + r.focusTime
    if (!slot) return false
    const at = Date.parse(slot)
    return start < at + (r.minutes || 30) * 60000 && at < start + duration * 60000
  })
}
export function defaultChoice(plan: Plan, items: RecordItem[], now: Date): Choice {
  const day = plan.kind === 'date' ? plan.target : plan.kind === 'calendar' ? plan.day : dateKey(now)
  const choice = { day, selected: plan.kind === 'assign' ? (plan.suggested ?? '') : '', time: '' }
  if (plan.kind !== 'calendar') return choice
  for (let offset = 0; offset < 7; offset++) {
    const candidate = moveDay(day, offset)
    if (plan.deadline && candidate > plan.deadline) break
    const end = candidate === plan.deadline ? 24 * 60 : 17 * 60
    for (let minutes = 9 * 60; minutes < end; minutes += duration) {
      const time =
        String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0')
      if (available(items, candidate, time, now)) return { ...choice, day: candidate, time }
    }
  }
  return choice
}

export function createdId(plan: Plan, key: string) {
  return key.replace(/-followup$/, plan.kind === 'calendar' ? '-review' : '-blocker')
}

// A review can choose only an eligible ID or date. No arbitrary patches or URLs arrive from the UI.
export function operation(
  plan: Plan,
  choice: Choice,
  items: RecordItem[],
  now: Date,
  key: string,
): Operation {
  const { day, time, selected } = choice
  if (plan.kind === 'compare') return { kind: 'compare' }
  if (plan.kind === 'dismiss') {
    if (!selected || !plan.claims.some((c) => c.id === selected)) throw Error('Choose the incorrect claim.')
    return { kind: 'dismiss', id: selected }
  }
  if (plan.kind === 'retire') {
    const row = plan.decisions.find((r) => r.id === selected)
    if (!row) throw Error('Choose which decision to cancel.')
    return { kind: 'update', row, patch: { status: 'Canceled' } }
  }
  if (plan.kind === 'assign') {
    if (!items.some((r) => r.id === selected && eligibleOwner(r))) throw Error('Choose an existing owner.')
    return { kind: 'update', row: plan.row, patch: { owner: selected } }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || dateKey(parseDay(day)) !== day || day < dateKey(now))
    throw Error('Choose today or a later date.')
  if (plan.kind === 'date') {
    if (plan.minimum && day < plan.minimum) throw Error('Choose a date after the upstream project target.')
    if (day === plan.row.target) throw Error('Choose a different date.')
    if (day < plan.row.start) throw Error('Choose a date on or after the start.')
    return { kind: 'update', row: plan.row, patch: { target: day } }
  }
  const id = createdId(plan, key)
  if (items.some((r) => r.id === id)) throw Error('This action has already been applied.')
  if (plan.kind === 'calendar') {
    if (plan.deadline && (day > plan.deadline || (day === plan.deadline && time > '23:45')))
      throw Error(
        plan.source?.kind === 'project'
          ? 'Choose a time on or before the project deadline.'
          : 'Choose a time on or before the commitment date.',
      )
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !available(items, day, time, now))
      throw Error('Choose a free time in the future.')
    return {
      kind: 'create',
      row: {
        ...draftItem('meeting'),
        id,
        title: plan.title,
        status: 'Planned',
        start: day,
        time,
        minutes: duration,
        sourceId: plan.source?.id,
      },
    }
  }
  const projectId = plan.subject?.kind === 'project' ? plan.subject.id : plan.subject?.projectId
  const project = items.find((r) => r.kind === 'project' && r.id === projectId)
  return {
    kind: 'create',
    row: {
      ...draftItem('risk', project?.team, project?.id),
      id,
      title: plan.title,
      status: 'In Progress',
      target: day,
      category: plan.upstream ? 'Dependency' : 'Risk',
      health: 'Medium',
      sourceId: plan.upstream?.id,
    },
  }
}

export function compareEntries(model: ReturnType<typeof knowledgeMap>, ids: string[]): Comparison {
  const connections = ids.map((id) =>
    (model.neighbors.get(id) ?? []).filter((edge) => {
      const entry = model.entries.get(edge.id)
      return entry && !entry.source && !entry.claim
    }),
  )
  const counts = new Map<string, number>()
  for (const edges of connections)
    for (const id of new Set(edges.map((e) => e.id))) counts.set(id, (counts.get(id) ?? 0) + 1)
  return ids.map((id, i) => ({
    id,
    title: model.entries.get(id)!.label,
    connections: connections[i].map(
      (edge) =>
        edge.label +
        ' · ' +
        model.entries.get(edge.id)!.label +
        (counts.get(edge.id)! > 1 ? ' · Shared' : ''),
    ),
  }))
}
