import { z } from 'zod'
import { record } from '../input.ts'
import type { RecordItem } from '../../src/workspace.ts'

/** One immutable source event. Version increases for each change to a given object. */
export type RawEvent = {
  id: string
  version: number
  at: number // Unix milliseconds
  payload: unknown
}

const reference = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
const activitySchema = z
  .strictObject({
    kind: z.enum([
      'commit',
      'pull_request',
      'review',
      'build',
      'deployment',
      'incident',
      'message',
      'measurement',
    ]),
    title: z.string().trim().min(1).max(2000),
    actorId: reference.optional(),
    projectId: reference.optional(),
    subjectId: reference.optional(),
    status: z.string().trim().min(1).max(120).optional(),
    value: z.number().optional(),
    unit: z.string().max(100).optional(),
    url: z.url({ protocol: /^https?$/ }).optional(),
  })
  .refine((a) => a.kind !== 'measurement' || a.value !== undefined)
export type Activity = z.infer<typeof activitySchema>

// External identities are resolved explicitly. Names and email are never join keys.
export type Identity = { personId: string }
export type RecordInput = Pick<RecordItem, 'kind' | 'title'> & Partial<Omit<RecordItem, 'id' | 'updated'>>
export type Change =
  | { type: 'record'; id: string; data: RecordInput | null }
  | { type: 'activity'; id: string; data: Activity | null }
  | { type: 'identity'; id: string; data: Identity | null }

export type Source = {
  source: string
  stream: string
  mapperVersion: number
  map: (event: RawEvent) => Change
}
export type Connector = Source & {
  readPage: (
    cursor: string,
    signal: AbortSignal,
  ) => Promise<{ events: RawEvent[]; cursor: string; done: boolean }>
}

export function check(value: unknown, field: string): asserts value {
  if (!value) throw new Error('Invalid ' + field)
}
export function key(value: unknown): asserts value is string {
  check(typeof value === 'string' && /^[A-Za-z0-9_.:@/-]{1,180}$/.test(value), 'source key')
}
function ref(value: unknown): asserts value is string {
  check(reference.safeParse(value).success, 'record reference')
}
export function validateRaw(event: RawEvent) {
  key(event?.id)
  check(
    Object.keys(event).every((k) => ['id', 'version', 'at', 'payload'].includes(k)),
    'event envelope',
  )
  check(Number.isSafeInteger(event.version) && event.version >= 0, 'event version')
  check(Number.isSafeInteger(event.at) && event.at >= 0 && event.at < 4102444800000, 'event timestamp')
  check(event.payload !== undefined, 'event payload')
}

export function normalize(raw: RawEvent, change: Change) {
  ref(change?.id)
  const { id, type } = change
  check(['activity', 'record', 'identity'].includes(type), 'change type')
  const edges: [string, string][] = []
  function edge(role: string, to: unknown) {
    if (to === undefined || to === '') return
    ref(to)
    edges.push([role, to])
  }
  const row = {
    entity_id: id,
    entity_type: type,
    removed: Number(change.data === null),
    kind: '',
    title: '',
    status: '',
    project_id: '',
    actor_id: '',
    edges,
    data: '',
  }
  if (change.data === null) return row
  check(typeof change.data === 'object' && !Array.isArray(change.data), 'change data')
  if (change.type === 'identity') {
    ref(change.data.personId)
    edge('person', change.data.personId)
    return {
      ...row,
      kind: 'identity',
      actor_id: change.data.personId,
      data: JSON.stringify({ personId: change.data.personId }),
    }
  }
  if (change.type === 'activity') {
    const parsed = activitySchema.safeParse(change.data)
    check(parsed.success, 'activity')
    const a = parsed.data
    edge('project', a.projectId)
    edge('actor', a.actorId)
    edge('subject', a.subjectId)
    return {
      ...row,
      kind: a.kind,
      title: a.title,
      status: a.status ?? '',
      project_id: a.projectId ?? '',
      actor_id: a.actorId ?? '',
      data: JSON.stringify(a),
    }
  }
  const parsed = record.safeParse({
    body: '',
    start: '',
    target: '',
    projectId: '',
    status: 'Backlog',
    team: false,
    pinned: false,
    ...change.data,
    id,
    updated: raw.at,
  })
  check(parsed.success, 'dashboard record')
  const r: RecordItem = parsed.data
  check(!r.target || r.start <= r.target, 'date range')
  if (r.kind === 'link') check(z.url({ protocol: /^https?$/ }).safeParse(r.body).success, 'link')
  if (r.kind === 'meeting') check(r.start && r.time && r.minutes, 'meeting')
  edge('project', r.projectId)
  edge('owner', r.owner)
  edge('objective', r.objectiveId)
  edge('source', r.sourceId)
  edge('service', r.deployment?.serviceId ?? r.incident?.serviceId)
  edge('causedBy', r.incident?.causedBy)
  edge('fixes', r.deployment?.fixes)
  for (const dep of r.service?.dependencies ?? []) edge('dependsOn', dep)
  if (r.people !== undefined) {
    check(Array.isArray(r.people), 'people')
    for (const person of new Set(r.people)) edge('participant', person)
  }
  return {
    ...row,
    kind: r.kind,
    title: r.title,
    status: r.status,
    project_id: r.projectId,
    data: JSON.stringify(r),
  }
}
