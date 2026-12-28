import type { RecordItem } from '../../../workspace.ts'
import { endDate, forecast, people, type CapacityPlan } from '../../delivery/capacity/model.ts'
import { active } from '../../delivery/policy.ts'
import { levels, validateDelegation } from './model.ts'

export type ExamplePlan = (items: RecordItem[], today: string) => CapacityPlan

export function handoffPlans(items: RecordItem[], today: string, example?: ExamplePlan) {
  const plans = items.flatMap(({ kind, capacityPlan: plan, title, updated, id }) =>
    kind === 'report' && plan && endDate(plan) >= today ? [{ id, title, plan, updated }] : [],
  )
  if (example)
    plans.push({ id: 'example:sprint', title: 'Example sprint', plan: example(items, today), updated: 0 })
  return plans.sort((a, b) => {
    const futureA = a.plan.start > today
    const futureB = b.plan.start > today
    if (futureA !== futureB) return futureA ? 1 : -1
    if (futureA && a.plan.start !== b.plan.start) return a.plan.start.localeCompare(b.plan.start)
    return b.updated - a.updated
  })
}

export function compareOwners(items: RecordItem[], item: RecordItem, plan?: CapacityPlan) {
  const data = plan && forecast(items, plan)
  const loads = new Map(data?.members.map((row) => [row.person.id, row]))
  const counts = new Map<string, number>()
  for (const r of items) {
    if (r.kind === 'delegation' && r.owner && active(r)) counts.set(r.owner, (counts.get(r.owner) ?? 0) + 1)
  }
  const choices = people(items)
    .filter((p) => p.id !== item.owner)
    .map((person) => ({
      person,
      count: counts.get(person.id) ?? 0,
      load: loads.get(person.id),
    }))
  const incomplete = !!(
    data &&
    plan &&
    (data.missing ||
      data.unassigned ||
      data.stale ||
      data.members.length !== plan.team.length ||
      !data.work.length)
  )
  return { choices, incomplete }
}

export type Handoff = { owner: string; autonomy: (typeof levels)[number]; target: string; note: string }

export function handoff(
  item: RecordItem,
  items: RecordItem[],
  change: Handoff,
  today: string,
  at: number,
): RecordItem {
  if (item.kind !== 'delegation' || !active(item))
    throw Error('Only active responsibilities can be handed off.')
  const { owner, autonomy, target, note } = change
  const next = people(items).find((p) => p.id === owner)
  if (!next || owner === item.owner) throw Error('Choose a different active team member.')
  if (target <= today) throw Error('Schedule the next review after today.')
  const from = items.find((r) => r.id === item.owner)?.title ?? 'Me'
  const body =
    [today, from + ' → ' + next.title, autonomy, item.execution, 'Next review ' + target].join(' · ') +
    (note.trim() ? '\n' + note.trim() : '')
  const result = {
    ...item,
    owner,
    autonomy,
    target,
    nextStep: undefined,
    comments: [...(item.comments ?? []), { id: crypto.randomUUID(), at, body }],
  }
  validateDelegation(result, items)
  return result
}
