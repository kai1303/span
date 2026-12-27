import { z } from 'zod'
import { tiers, environments, outcomes, severities } from '../src/domains/operations/domain.ts'
import { kinds, stages } from '../src/workspace.ts'
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
const day = z.union([z.literal(''), z.iso.date()])
const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
  .optional()
const text = z.string().max(4096).optional()
const rating = z.enum(['High', 'Low']).optional()
const num = z.number().optional()
const timestamp = z.int().positive().max(253402300799999)
const link = z
  .url({ protocol: /^https?$/ })
  .refine((v) => {
    const url = new URL(v)
    return !url.username && !url.password
  })
  .optional()
const event = { serviceId: id, environment: z.enum(environments), at: timestamp, url: link }
export const deployment = z
  .strictObject({
    ...event,
    committedAt: timestamp.optional(),
    recoveredAt: timestamp.optional(),
    revision: z.string().trim().min(1).max(256).optional(),
    outcome: z.enum(outcomes),
    fixes: id.optional(),
  })
  .refine(
    (d) =>
      (d.committedAt ?? 0) <= d.at &&
      (!d.recoveredAt ||
        (d.recoveredAt >= d.at && ['Intervention required', 'Rolled back'].includes(d.outcome))),
  )
export const incident = z
  .strictObject({
    ...event,
    severity: z.enum(severities),
    resolvedAt: timestamp.optional(),
    causedBy: id.optional(),
  })
  .refine((i) => !i.resolvedAt || i.resolvedAt >= i.at)
export const record = z
  .strictObject({
    service: z
      .strictObject({
        teamName: z.string().trim().min(1).max(256),
        tier: z.enum(tiers),
        dependencies: z.array(id).max(100).optional(),
        repository: link,
        runbook: link,
      })
      .optional(),
    deployment: deployment.optional(),
    incident: incident.optional(),
    id,
    kind: z.enum(kinds),
    title: z.string().trim().min(1).max(500),
    body: z.string().max(500000),
    projectId: z.string(),
    status: z.enum(stages),
    start: day,
    target: day,
    team: z.boolean(),
    updated: z.number(),
    pinned: z.boolean(),
    priority: z.enum(['Urgent', 'High', 'Medium', 'Low']).optional(),
    labels: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
    comments: z
      .array(z.strictObject({ id, body: z.string().trim().min(1).max(10000), at: z.int().nonnegative() }))
      .max(1000)
      .optional(),
    people: z.array(id).optional(),
    objectiveId: text,
    sourceId: text,
    role: text,
    cadence: text,
    power: rating,
    interest: rating,
    communication: text,
    rationale: text,
    owner: text,
    category: text,
    health: text,
    time,
    minutes: z.number().int().min(1).max(1440).optional(),
    focusDate: day.optional(),
    focusTime: time,
    unit: text,
    baseline: num,
    value: num,
    goal: num,
    completedAt: num,
    history: z.array(z.object({ date: z.iso.date(), value: z.number() })).optional(),
  })
  .refine((row) =>
    (['service', 'deployment', 'incident'] as const).every(
      (key) => (row.kind === key) === (row[key] !== undefined),
    ),
  )
