import { bindingSchema, connections } from './provisioning.ts'
import { z } from 'zod'
import { moveDay, parseDay } from '../../../design-system/dates.ts'
import type { RecordItem } from '../../../workspace.ts'
import defaults from './defaults.json' with { type: 'json' }

export const stages = [
  'Preboarding',
  'Access setup',
  'First day',
  'First week',
  'First 30 days',
  'Probation review',
] as const
const date = z.union([z.literal(''), z.iso.date()])
export const accessStates = ['Pending', 'Requested', 'Granted', 'Verified', 'Not required'] as const
const accessSchema = z.strictObject({
  binding: bindingSchema.optional(),
  level: z.string().max(160),
  status: z.enum(accessStates),
  note: z.string().max(300),
  date,
})
export type Access = z.infer<typeof accessSchema>
export function pendingAccess(): Access {
  return { level: '', status: 'Pending', note: '', date: '' }
}
const task = z.strictObject({
  access: accessSchema.optional(),
  title: z
    .string()
    .max(160)
    .refine((s) => !!s.trim()),
  owner: z.string().regex(/^[a-zA-Z0-9_-]{0,100}$/),
  offset: z.int().min(-365).max(730),
  done: z.boolean(),
})
export const systemList = z
  .array(task)
  .max(20)
  .refine(
    (list) =>
      list.every((t) => validAccess(t)) &&
      new Set(list.map((t) => t.title.trim().toLowerCase())).size === list.length,
  )
export const onboardingSchema = z
  .strictObject({
    start: date,
    review: date,
    stage: z.int().min(0).max(stages.length),
    lists: z.array(z.array(task).max(20)).length(stages.length),
  })
  .refine(
    (p) =>
      (!p.stage || !!p.start) &&
      (!p.review || (!!p.start && p.review > p.start)) &&
      p.lists.slice(0, p.stage).every((l, i) => i === 1 || l.every((t) => t.done)),
  )
  .refine((p) => p.lists.every((list, i) => i === 1 || list.length > 0))
  .refine((p) => p.lists.every((list, i) => list.every((t) => (i === 1 ? validAccess(t) : !t.access))))
  .refine((p) => new Set(p.lists[1]?.map((t) => t.title.trim().toLowerCase())).size === p.lists[1]?.length)
export type Plan = z.infer<typeof onboardingSchema>
export type Task = z.infer<typeof task>
export function validAccess(t: Task) {
  const a = t.access
  if (!a) return false
  if (
    a.binding &&
    (!connections[a.binding.provider].levels.includes(a.level) ||
      (!a.binding.account && !['Pending', 'Not required'].includes(a.status)))
  )
    return false
  const skipped = a.status === 'Not required'
  const resolved = a.status === 'Verified' || skipped
  return (
    t.done === resolved &&
    !!a.date === resolved &&
    (a.status === 'Pending' || (!!t.owner && (skipped ? !!a.note.trim() : !!a.level.trim())))
  )
}
export function initialPlan(): Plan {
  return {
    start: '',
    review: '',
    stage: 0,
    lists: defaults.map((list, i) =>
      list.map(([title, offset]) => ({
        title: String(title),
        offset: Number(offset),
        done: false,
        owner: '',
        ...(i === 1 ? { access: pendingAccess() } : {}),
      })),
    ),
  }
}
export function acceptsPlan(kind: string, p: Plan) {
  return (
    kind === 'person' ||
    (kind === 'position' &&
      p.lists[1].length > 0 &&
      !p.stage &&
      !p.start &&
      !p.lists
        .flat()
        .some((t) => t.done || (t.access && (t.access.status !== 'Pending' || !!t.access.binding?.account))))
  )
}
export function validateOnboarding(row: RecordItem, items: RecordItem[]) {
  const p = row.onboarding
  if (!p && !row.systemAccess) return
  if (row.systemAccess && (p || row.kind !== 'person' || !systemList.safeParse(row.systemAccess).success))
    throw Error('Check the system names and access details.')
  if (p && (!onboardingSchema.safeParse(p).success || !acceptsPlan(row.kind, p)))
    throw Error('Check the start date, checklist and completed stages.')
  const ids = new Set(items.filter((r) => r.kind === 'person').map((r) => r.id))
  if ((p?.lists.flat() ?? row.systemAccess ?? []).some((t) => t.owner && !ids.has(t.owner)))
    throw Error('Choose an existing Team member as the task owner.')
}
export function planFor(row: RecordItem) {
  if (row.onboarding) return row.onboarding
  const plan = initialPlan()
  if (row.systemAccess) plan.lists[1] = row.systemAccess
  return plan
}
export function systemsFor(row: RecordItem) {
  return row.onboarding?.lists[1] ?? row.systemAccess ?? []
}
export function withSystems(row: RecordItem, systems: Task[]): RecordItem {
  const p = row.onboarding
  return p
    ? { ...row, onboarding: { ...p, lists: p.lists.map((l, i) => (i === 1 ? systems : l)) } }
    : { ...row, systemAccess: systems }
}
export function due(p: Plan, task: Task) {
  if (!p.start || !Number.isFinite(task.offset)) return ''
  return moveDay(p.start, task.offset)
}
export function displayDay(day: string) {
  return day
    ? parseDay(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : 'Start date pending'
}
export function canAdvance(p: Plan) {
  return (
    !!p.start &&
    p.stage < stages.length &&
    p.lists[p.stage].every((t) => t.done && (p.stage !== 1 || validAccess(t)))
  )
}
export function advance(p: Plan): Plan {
  if (!canAdvance(p)) throw Error('Set a start date and finish the current checklist first.')
  return { ...p, stage: p.stage + 1 }
}
export function extend(p: Plan, review: string, today: string): Plan {
  if (
    p.stage !== stages.length - 1 ||
    !p.start ||
    !z.iso.date().safeParse(review).success ||
    review <= today ||
    review <= p.start ||
    review <= p.review
  )
    throw Error('Choose a later review date.')
  const offset = Math.round((parseDay(review).getTime() - parseDay(p.start).getTime()) / 86400000)
  const last = p.lists[p.stage]
  const shift = offset - Math.max(...last.map((t) => t.offset))
  if (shift <= 0 || offset > 730) throw Error('Choose a later review within 730 days of the start date.')
  return {
    ...p,
    review,
    lists: p.lists.map((l, i) =>
      i !== p.stage ? l : l.map((t) => ({ ...t, done: false, offset: t.offset + shift })),
    ),
  }
}
export function nextTask(plan: Plan) {
  return plan.lists[plan.stage]?.filter((t) => !t.done).sort((a, b) => a.offset - b.offset)[0]
}
