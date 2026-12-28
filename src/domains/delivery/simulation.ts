import { dateKey, parseDay } from '../../design-system/dates.ts'
import type { RecordItem } from '../../workspace.ts'
import { active } from './policy.ts'
import type { Calibration } from './calibration.ts'
import { inScope, measureDelivery, type FinishRange } from './forecast.ts'

export type Scenario = {
  project: string
  target: string
  defer: string[]
  include: string[]
  add: string[]
  remove: string[]
}
export type Dependency = [dependent: string, upstream: string]

export const baseline = (project: RecordItem): Scenario => ({
  project: project.id,
  target: project.target,
  defer: [],
  include: [],
  add: [],
  remove: [],
})
const links = (r: RecordItem) => r.kind === 'risk' && active(r) && r.category === 'Dependency' && r.sourceId
export function choices(items: RecordItem[], project: string, edges: Dependency[]) {
  const projects = items.filter((r) => r.kind === 'project' && active(r))
  const selected = projects.find((p) => p.id === project)
  if (!selected) throw Error('Choose an active project.')
  const tasks = items.filter((r) => r.kind === 'issue' && active(r) && r.projectId === project)
  const remove = items.filter((r) => links(r) && r.projectId === project)
  const sources = new Set([
    ...remove.map((r) => r.sourceId),
    ...edges.filter(([id]) => id === project).map(([, id]) => id),
  ])
  return {
    selected,
    projects,
    include: tasks.filter((t) => t.status === 'Backlog' && !t.target),
    defer: tasks.filter((t) => t.status !== 'Backlog' || t.target),
    remove,
    add: projects.filter((p) => p.id !== project && !sources.has(p.id)),
  }
}

function network(items: RecordItem[], edges: Dependency[], draft: Scenario) {
  const parents = new Map<string, Set<string>>()
  const nodes = new Map(
    items.filter((r) => active(r) && (r.kind === 'project' || r.kind === 'commitment')).map((r) => [r.id, r]),
  )
  function connect(id: string, parent?: string) {
    if (!parent || !nodes.has(id) || nodes.get(parent)?.kind !== 'project') return
    if (!parents.has(id)) parents.set(id, new Set())
    parents.get(id)!.add(parent)
  }
  for (const r of items) {
    if (links(r) && !draft.remove.includes(r.id)) connect(r.projectId, r.sourceId)
    if (r.kind === 'commitment') connect(r.id, r.projectId)
  }
  for (const [id, parent] of edges) connect(id, parent)
  for (const parent of draft.add) connect(draft.project, parent)
  return { nodes, parents }
}

const difference = (later: string, earlier: string) => (Date.parse(later) - Date.parse(earlier)) / 86400000
type Timing = {
  target: string
  finish?: string
  historicalRange?: FinishRange
  gate: string
  ready: string
  driver?: string
  late?: number
  unknown: boolean
}

// A prerequisite gates delivery, not the start of all work. Use the later of
// its promised date and measured finish, allowing parallel work and same-day handoff.
function evaluate(
  items: RecordItem[],
  edges: Dependency[],
  draft: Scenario,
  today: string,
  calibration?: Calibration,
) {
  const { nodes, parents } = network(items, edges, draft)
  const project = nodes.get(draft.project)!
  const tasks = new Map<string, RecordItem[]>()
  for (const r of items) {
    if (r.kind !== 'issue') continue
    if (!tasks.has(r.projectId)) tasks.set(r.projectId, [])
    tasks.get(r.projectId)!.push(r)
  }
  const pace = (p: RecordItem) => measureDelivery(p, tasks.get(p.id) ?? [], today, calibration)
  const timings = new Map<string, Timing>()
  const pending = new Set<string>()
  function visit(id: string): Timing {
    const prior = timings.get(id)
    if (prior) return prior
    if (pending.has(id)) throw Error('Circular dependency. Remove the loop to model delivery.')
    if (pending.size >= 100) throw Error('This dependency chain is too long to estimate safely.')
    pending.add(id)
    const row = nodes.get(id)!
    const work = row.kind === 'project' ? pace(row) : undefined
    let gate = '',
      driver: string | undefined
    let unknown = !!work && !work.projected
    for (const parent of parents.get(id) ?? []) {
      const upstream = visit(parent)
      if (upstream.ready > gate) {
        gate = upstream.ready
        driver = nodes.get(parent)?.title
      }
      unknown ||= !upstream.ready || upstream.unknown
    }
    const target = row.target
    const finish = work?.projected && (gate > work.projected ? gate : work.projected)
    const bound = finish || gate
    const ready = target > bound ? target : bound
    const late =
      target && bound && (bound > target || !unknown) ? Math.max(0, difference(bound, target)) : undefined
    // Hold upstream handoff estimates fixed. Never suggest a bounded range
    // for an unknown dependency chain.
    const range = work?.historicalRange
    const historicalRange =
      range && !unknown
        ? {
            earliest: gate > range.earliest ? gate : range.earliest,
            latest: gate > range.latest ? gate : range.latest,
          }
        : undefined
    const value = {
      target,
      finish,
      gate,
      ready,
      driver,
      late,
      unknown,
      ...(historicalRange ? { historicalRange } : {}),
    }
    timings.set(id, value)
    pending.delete(id)
    return value
  }
  const own = visit(project.id)
  const downstream = new Set([project.id])
  const children = new Map<string, string[]>()
  for (const [id, list] of parents)
    for (const parent of list) {
      if (!children.has(parent)) children.set(parent, [])
      children.get(parent)!.push(id)
    }
  for (const id of downstream) for (const child of children.get(id) ?? []) downstream.add(child)
  downstream.delete(project.id)
  const affected = [...downstream].map((id) => ({ row: nodes.get(id)!, timing: visit(id) }))
  const measured = pace(project)
  const { priorWeek, recentWeek, remaining, target } = measured.basis
  const gap =
    target && measured.needed !== undefined
      ? Math.max(
          0,
          remaining -
            Math.floor(
              ((priorWeek + recentWeek) * Math.max(0, difference(target, today) + 1 - measured.adjustment)) /
                14,
            ),
        )
      : undefined
  return {
    own,
    measured,
    gap,
    affected,
    upstream: [...(parents.get(project.id) ?? [])].map((id) => ({
      id,
      title: nodes.get(id)!.title,
      ready: visit(id).ready,
      fromGraph: edges.some(([subject, object]) => subject === project.id && object === id),
    })),
  }
}

export function simulate(
  items: RecordItem[],
  edges: Dependency[],
  draft: Scenario,
  today: string,
  calibration?: Calibration,
) {
  const opts = choices(items, draft.project, edges)
  const { selected } = opts
  const { target } = draft
  const changed = target !== selected.target
  if (
    changed &&
    (!target || dateKey(parseDay(target)) !== target || target < today || target < selected.start)
  )
    throw Error('Choose a valid deadline on or after today and the project start.')
  const edits = changed ? ['Deadline · ' + (selected.target || 'Unset') + ' → ' + target] : []
  for (const key of ['defer', 'include', 'remove', 'add'] as const) {
    if (new Set(draft[key]).size !== draft[key].length) throw Error('Select each change once.')
    for (const id of draft[key]) {
      const row = opts[key].find((r) => r.id === id)
      if (!row) throw Error('The selected record is no longer available. Refresh the simulation.')
      if (key === 'include' && target && row.start > target)
        throw Error(row.title + ' starts after the proposed deadline.')
      const label = {
        defer: 'Move to backlog',
        include: 'Move to Planned',
        remove: 'Cancel dependency',
        add: 'Add dependency on',
      }[key]
      const unique = opts[key].filter((o) => o.title === row.title).length === 1
      edits.push(
        label +
          ' · ' +
          row.title +
          (unique ? '' : ' · ' + id.slice(0, 8)) +
          (key === 'defer' && (row.target || row.start) ? ' (clear start and due dates)' : ''),
      )
    }
  }
  if (edits.length > 25) throw Error('Choose up to 25 changes at a time.')
  const updated = items.map((r) => {
    if (r.id === selected.id) return { ...r, target }
    if (draft.defer.includes(r.id)) return { ...r, status: 'Backlog' as const, start: '', target: '' }
    if (draft.include.includes(r.id)) return { ...r, status: 'Planned' as const }
    return r
  })
  const before = evaluate(items, edges, baseline(selected), today, calibration)
  const after = evaluate(updated, edges, draft, today, calibration)
  const affected = before.affected
    .map(({ row, timing }, i) => ({
      id: row.id,
      title: row.title,
      kind: row.kind,
      before: timing,
      after: after.affected[i].timing,
    }))
    .sort(
      (a, b) =>
        Number(!!b.after.late) - Number(!!a.after.late) || a.after.target.localeCompare(b.after.target),
    )
  const shifted = opts.defer.filter(
    (r) => !draft.defer.includes(r.id) && inScope(r, target) !== inScope(r, selected.target),
  )
  return { before, after, edits, affected, shifted }
}
export type Simulation = ReturnType<typeof simulate>
