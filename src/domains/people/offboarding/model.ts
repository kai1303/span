import { z } from 'zod'
import type { RecordItem } from '../../../workspace.ts'
import { systemsFor } from '../onboarding/model.ts'

export const steps = ['Handover', 'Access removal', 'Final review'] as const
export const checks = {
  work: 'Transfer open work and project ownership',
  knowledge: 'Share documentation and handover notes',
  inventory: 'Confirm every system and outstanding invitation is listed',
  equipment: 'Collect equipment and physical keys',
  exit: 'Complete the exit conversation and final paperwork',
} as const
const handoverTask = z.enum(['work', 'knowledge'])
const finalTask = z.enum(['equipment', 'exit'])
export const taskOrderSchema = z
  .tuple([handoverTask, handoverTask, finalTask, finalTask])
  .refine(([a, b, c, d]) => a !== b && c !== d)
export type DepartureTask = z.infer<typeof taskOrderSchema>[number]
export const defaultTaskOrder: z.infer<typeof taskOrderSchema> = ['work', 'knowledge', 'equipment', 'exit']

export const removalSchema = z.strictObject({
  system: z.string().min(1).max(160),
  outcome: z.enum(['Removed', 'No access']),
  date: z.iso.date(),
  note: z
    .string()
    .max(300)
    .refine((s) => !!s.trim()),
})
export type Removal = z.infer<typeof removalSchema>
export const departureSchema = z.strictObject({
  lastDay: z.iso.date(),
  owner: z.string().regex(/^[a-zA-Z0-9_-]{0,100}$/),
  taskOrder: taskOrderSchema.optional(),
  work: z.boolean(),
  knowledge: z.boolean(),
  inventory: z.boolean(),
  equipment: z.boolean(),
  exit: z.boolean(),
  removals: z.array(removalSchema).max(20),
  completed: z.union([z.literal(''), z.iso.date()]),
})
export type Departure = z.infer<typeof departureSchema>
export function newDeparture(): Departure {
  return {
    lastDay: '',
    owner: '',
    work: false,
    knowledge: false,
    inventory: false,
    equipment: false,
    exit: false,
    removals: [],
    completed: '',
  }
}
export function pendingSystems(row: RecordItem, plan: Departure) {
  return systemsFor(row).filter((s) => !plan.removals.some((r) => r.system === s.title))
}
export function departureProgress(row: RecordItem, plan: Departure) {
  return [
    { name: steps[0], done: Number(plan.work) + Number(plan.knowledge), total: 2 },
    {
      name: steps[1],
      done: Number(plan.inventory) + plan.removals.length,
      total: 1 + systemsFor(row).length,
    },
    { name: steps[2], done: Number(plan.equipment) + Number(plan.exit), total: 2 },
  ]
}
export function phase(row: RecordItem, plan: Departure) {
  if (plan.completed) return 3
  if (!plan.work || !plan.knowledge) return 0
  if (!plan.inventory || pendingSystems(row, plan).length) return 1
  return 2
}
export function ready(row: RecordItem, plan: Departure) {
  return (
    plan.work &&
    plan.knowledge &&
    plan.inventory &&
    plan.equipment &&
    plan.exit &&
    !pendingSystems(row, plan).length
  )
}
export function validDeparture(row: RecordItem) {
  const plan = row.offboarding
  if (!plan) return true
  if (row.kind !== 'person' || !departureSchema.safeParse(plan).success || plan.owner === row.id) return false
  const titles = new Set(systemsFor(row).map((t) => t.title))
  return (
    plan.removals.every((r) => titles.delete(r.system) && (!plan.completed || r.date <= plan.completed)) &&
    (!plan.completed || (plan.completed >= plan.lastDay && ready(row, plan)))
  )
}
