import { moveDay, parseDay } from '../../../design-system/dates.ts'
import { dayPlan } from '../../../design-system/home/schedule.ts'
import { draftItem, type RecordItem } from '../../../workspace.ts'
import { reportable } from '../../insights/privacy.ts'
import { schedule } from '../../workspace/domain.ts'
import { active } from '../policy.ts'

export type Estimate = {
  id: string
  owner: string
  reviewer: string
  mode: 'assisted' | 'delegated'
  build?: number
  review?: number
  prep?: number
  verify?: number
  runtime?: number
}
export type CapacityPlan = {
  start: string
  weeks: 1 | 2 | 4
  buffer: number
  team: { id: string; support: number }[]
  work: Estimate[]
}

export const endDate = (plan: CapacityPlan) => moveDay(plan.start, plan.weeks * 7 - 1)
export const hours = (n: number) => Number(n.toFixed(2)) + 'h'
export const people = (items: RecordItem[]) =>
  items.filter((r) => r.kind === 'person' && active(r)).sort((a, b) => a.title.localeCompare(b.title))

export function candidates(items: RecordItem[]) {
  return reportable(items)
    .filter((r) => active(r) && (r.kind === 'issue' || r.kind === 'commitment'))
    .sort((a, b) => (a.target || '9999').localeCompare(b.target || '9999') || a.title.localeCompare(b.title))
}

export function estimate(item: RecordItem, team: CapacityPlan['team']): Estimate {
  const owner = team.find((p) => p.id === item.owner)?.id ?? ''
  return { id: item.id, owner, reviewer: owner, mode: 'assisted' }
}

export function newPlan(items: RecordItem[], start: string): CapacityPlan {
  const team = people(items).map(({ id }) => ({ id, support: 0 }))
  const plan: CapacityPlan = { start, weeks: 2, buffer: 15, team, work: [] }
  const end = endDate(plan)
  plan.work = candidates(items)
    .filter((r) => r.target >= start && r.target <= end)
    .map((r) => estimate(r, team))
  return plan
}

export function effort(row: Estimate, mode = row.mode) {
  const delegated = mode === 'delegated'
  const work = delegated ? row.prep : row.build
  const review = delegated ? row.verify : row.review
  const runtime = delegated ? row.runtime : 0
  return {
    work: work ?? 0,
    review: review ?? 0,
    runtime: runtime ?? 0,
    missing: work == null || review == null || (delegated && (!runtime || !review)),
  }
}

function availability(items: RecordItem[], plan: CapacityPlan) {
  const roster = new Map(people(items).map((person) => [person.id, person]))
  const days = Array.from({ length: plan.weeks * 7 }, (_, i) => moveDay(plan.start, i)).filter(
    (d) => ![0, 6].includes(parseDay(d).getDay()),
  )
  const meetings = items.filter((r) => r.kind === 'meeting' && r.status !== 'Canceled')
  return plan.team.flatMap(({ id, support }) => {
    const person = roster.get(id)
    if (!person) return []
    const present = days.filter((d) => !person.daysOff?.some((r) => r.start <= d && d <= r.end))
    const events = schedule(meetings.filter((r) => r.people?.includes(id) || r.owner === id))
    const busy = present.reduce((total, d) => total + (dayPlan(events, d)?.busyMinutes ?? 0), 0) / 60
    const net = present.length * 8 - busy - support
    const free = Math.max(0, net)
    const reserve = (free * plan.buffer) / 100
    return [
      {
        person,
        gross: days.length * 8,
        leave: (days.length - present.length) * 8,
        meetings: busy,
        support,
        reserve,
        available: free - reserve,
        supportOver: free - net,
        work: 0,
        review: 0,
      },
    ]
  })
}

export function forecast(items: RecordItem[], plan: CapacityPlan) {
  const rows = availability(items, plan)
  const byId = new Map(rows.map((r) => [r.person.id, r]))
  const options = candidates(items)
  const open = new Set(options.map((r) => r.id))
  const work = plan.work.filter((r) => open.has(r.id))
  let human = 0,
    review = 0,
    runtime = 0,
    missing = 0,
    unassigned = 0
  for (const row of work) {
    const cost = effort(row)
    const owner = byId.get(row.owner),
      reviewer = byId.get(row.reviewer)
    if (cost.missing) missing++
    if (!owner || (cost.review > 0 && !reviewer)) unassigned++
    if (owner) owner.work += cost.work
    if (reviewer) reviewer.review += cost.review
    human += cost.work + cost.review
    review += cost.review
    runtime += cost.runtime
  }
  const members = rows.map((r) => {
    const load = r.work + r.review
    return { ...r, load, remaining: r.available - load - r.supportOver }
  })
  const over = members.filter((m) => m.remaining < -1e-8)
  const available = members.reduce((sum, m) => sum + m.available, 0)
  const stale = plan.work.length - work.length
  const ready =
    !!work.length && !missing && !unassigned && !over.length && !stale && members.length === plan.team.length
  return {
    members,
    work,
    options,
    stale,
    available,
    human,
    review,
    runtime,
    over,
    missing,
    unassigned,
    ready,
  }
}
export type Forecast = ReturnType<typeof forecast>

// Replace the open estimate instead of charging the selected workflow twice.
export function projectedLoad(members: Forecast['members'], next: Estimate, previous?: Estimate) {
  function assigned(id: string, row?: Estimate) {
    if (!row) return 0
    const cost = effort(row)
    return (row.owner === id ? cost.work : 0) + (row.reviewer === id ? cost.review : 0)
  }
  return members
    .filter(({ person }) =>
      [next.owner, next.reviewer, previous?.owner, previous?.reviewer].includes(person.id),
    )
    .map(({ person, remaining }) => ({
      person,
      remaining: remaining + assigned(person.id, previous) - assigned(person.id, next),
    }))
}

export function snapshot(plan: CapacityPlan, result: Forecast, title: string) {
  const { available, human, review, runtime, missing, unassigned, over, work, members } = result
  return {
    ...draftItem('report'),
    title: title.trim(),
    start: plan.start,
    category: 'Capacity planning',
    capacityPlan: { ...plan, work, team: members.map((m) => ({ id: m.person.id, support: m.support })) },
    body: [
      plan.start + ' – ' + endDate(plan) + ' · ' + work.length + ' items',
      hours(available) + ' available · ' + hours(human) + ' planned including ' + hours(review) + ' review',
      hours(runtime) + ' agent runtime (separate)',
      missing + ' incomplete estimates · ' + unassigned + ' unassigned · ' + over.length + ' overloaded',
    ].join('\n'),
  }
}
