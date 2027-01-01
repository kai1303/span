import type { RecordItem } from '../../workspace.ts'
import type { Development } from './developmentGraph.ts'
import { knowledgeGraph } from './knowledgeGraph.ts'
import {
  finishMap,
  knowledgeMap,
  recordEntry,
  relationshipLabels,
  visibleKnowledge,
  type Connection,
  type Entry,
} from './knowledgeMap.ts'
import { usableClaims } from './reviewedKnowledge.ts'

type Inputs = Parameters<typeof knowledgeMap>
type Model = ReturnType<typeof knowledgeMap>

// Sources publish immutable snapshots. Polls may return new JSON objects for unchanged rows.
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
function crossesTime(at: number, previous: number, current: number) {
  return Math.min(previous, current) < at && at <= Math.max(previous, current)
}

function sameDevelopment(before?: Development, after?: Development) {
  if (before === after) return true
  if (
    !before ||
    !after ||
    !same(before.examples, after.examples) ||
    before.pulls.length !== after.pulls.length
  )
    return false
  return before.pulls.every((p, i) => {
    const next = after.pulls[i]
    if (!same(p, next)) return false
    // A clock tick can activate a previously future review, merge or pull.
    return (
      before.now === after.now ||
      [p.created, p.first, p.approved, p.merged].every(
        (t) => t == null || !crossesTime(t * 1000, before.now, after.now),
      )
    )
  })
}

function developmentInput(row?: RecordItem) {
  if (!row || row.status === 'Canceled') return
  if (row.kind === 'deployment') return row.deployment
  if (row.kind === 'issue' && row.labels?.some((l) => l.includes('#'))) return row.labels
  if (row.kind === 'service') return row.service?.repository
}

function relations(row: RecordItem) {
  return [
    row.projectId,
    row.objectiveId,
    row.owner,
    row.people,
    row.sourceId,
    row.category,
    row.service?.dependencies,
    row.deployment?.serviceId,
    row.deployment?.fixes,
    row.incident?.serviceId,
    row.incident?.causedBy,
  ]
}

// Reuse the derived graph only while every input to its projections is unchanged.
// Recheck visibility over the complete snapshot, including descendants of private records.
function patch(model: Model, previous: Inputs, current: Inputs): Model | undefined {
  const [items, claims, monitoring, view, development] = current
  if (!same(previous[5], current[5])) return
  if (view !== previous[3] || !same(monitoring, previous[2]) || !sameDevelopment(previous[4], development))
    return
  const clock = development && previous[4] && development.now !== previous[4].now
  const hasFactory = !!current[5]?.some((r) => r.sessions.length)
  const sameRows = items === previous[0]
  if (sameRows && !clock) return model
  const visible = visibleKnowledge(items)
  if (!same(model.claims, usableClaims(visible, claims))) return
  const records = new Map(visible.map((r) => [r.id, r]))
  if (records.size !== visible.length) return
  const dirty = new Set<string>()
  let reconnect = false
  let reorder = false
  const oldRows = model.entries.values()
  for (const row of visible) {
    const prior = model.entries.get(row.id)
    const old = prior?.row
    if (prior && !old) return
    if (clock && row.deployment && crossesTime(row.deployment.at, previous[4]!.now, development!.now)) return
    if (oldRows.next().value?.id !== row.id) reorder = true
    if (
      clock &&
      hasFactory &&
      row.incident &&
      crossesTime(row.incident.at, previous[4]!.now, development!.now)
    )
      return
    if (same(old, row)) continue
    if (hasFactory && (row.incident || old?.incident || row.deployment || old?.deployment)) return
    if (monitoring && (row.incident || old?.incident)) return
    if (old && old.kind !== row.kind) return
    if (row.kind === 'service' || row.kind === 'document' || row.service || old?.service) return
    if (development && !same(developmentInput(old), developmentInput(row))) return
    if (!old || !same(relations(old), relations(row))) reconnect = true
    dirty.add(row.id)
  }
  if (reorder || oldRows.next().value?.row) {
    reorder = true
    reconnect = true
    for (const e of model.entries.values()) {
      if (!e.row) break
      if (records.has(e.id)) continue
      if (
        (monitoring && e.row.incident) ||
        (hasFactory && (e.row.incident || e.row.deployment)) ||
        e.row.service ||
        e.row.kind === 'document' ||
        e.row.kind === 'service' ||
        (development && developmentInput(e.row))
      )
        return
      dirty.add(e.id)
    }
  }
  if (
    current[5]?.some(
      (repo) =>
        repo.sessions.some((run) => dirty.has(run.task)) ||
        repo.lessons?.some(
          (lesson) => dirty.has(lesson.ticket) || lesson.uses?.some((use) => dirty.has(use.ticket)),
        ),
    )
  )
    return
  if (!dirty.size && !reconnect) return model
  // PR links are ordered by task/deployment occurrence. Reordered linked rows need a fresh projection.
  if (reorder && development) {
    const linked = (rows: RecordItem[]) => rows.filter((r) => developmentInput(r)).map((r) => r.id)
    if (!same(linked(visibleKnowledge(previous[0])), linked(visible))) return
  }
  const entries = reorder ? new Map<string, Entry>() : new Map(model.entries)
  let resort = reorder
  for (const row of visible) {
    const old = model.entries.get(row.id)
    if (
      !old ||
      dirty.has(row.id) ||
      dirty.has(row.projectId) ||
      dirty.has(row.incident?.serviceId ?? '') ||
      dirty.has(row.deployment?.serviceId ?? '')
    ) {
      const entry = recordEntry(row, records)
      if (entry.branch !== old?.branch || entry.label !== old?.label) resort = true
      entries.set(row.id, entry)
      dirty.add(row.id)
    } else if (reorder) entries.set(row.id, old)
  }
  if (reorder) for (const e of model.entries.values()) if (!e.row) entries.set(e.id, e)
  const sorted = resort ? undefined : model.all.map((e) => (dirty.has(e.id) ? entries.get(e.id)! : e))
  const updated = reconnect ? recordLinks(model, visible, records, dirty) : model
  if (!updated) return
  const { links, neighbors, edges, recordLinkCount } = updated
  return finishMap(
    {
      entries,
      links,
      neighbors,
      recordLinkCount,
      edges,
      claims: model.claims,
      infrastructure: model.infrastructure,
      recoveryEnvironments: model.recoveryEnvironments,
    },
    { index: model.cachedSearch(), dirty, sorted },
  )
}

// Record links form the first block in knowledgeMap. Rebuild that block with the
// canonical relationship rules, preserving evidence and the rest of the graph.
function recordLinks(
  model: Model,
  visible: RecordItem[],
  records: Map<string, RecordItem>,
  dirty: Set<string>,
) {
  const graph = knowledgeGraph(visible, model.claims)
  const edges = graph.edges
  const base: Connection[] = []
  const byFrom = new Map<string, Connection[]>()
  for (let i = 0; i < model.recordLinkCount; i++) {
    const link = model.links[i]
    const list = byFrom.get(link.from)
    if (list) list.push(link)
    else byFrom.set(link.from, [link])
  }
  for (const { id } of visible) {
    const old = byFrom.get(id) ?? []
    for (const { from, to, relation, pattern } of graph.edges(id)) {
      if (from !== id) continue
      const labels: [string, string] = pattern
        ? [pattern.verb, '← ' + pattern.verb]
        : relationshipLabels[relation]
      const prior = old.find((l) => l.to === to && l.relation === relation && l.labels[0] === labels[0])
      if (!prior && pattern) return
      base.push(prior ?? { from, to, relation, labels, evidence: [] })
    }
  }
  const links = base.concat(model.links.slice(model.recordLinkCount))
  const recordLinkCount = base.length
  const neighbors = new Map(model.neighbors)
  // Only replace adjacency for records whose directed edges changed.
  for (const id of records.keys()) {
    const before = model.edges(id),
      after = edges(id)
    if (
      before.length !== after.length ||
      before.some(
        (e, i) =>
          e.from !== after[i].from ||
          e.to !== after[i].to ||
          e.relation !== after[i].relation ||
          e.pattern?.verb !== after[i].pattern?.verb,
      )
    )
      dirty.add(id)
  }
  for (const id of dirty) {
    if (records.has(id)) neighbors.set(id, [])
    else neighbors.delete(id)
  }
  for (const { from, to, labels } of links) {
    if (dirty.has(from)) neighbors.get(from)?.push({ id: to, label: labels[0] })
    if (dirty.has(to)) neighbors.get(to)?.push({ id: from, label: labels[1] })
  }
  return { links, neighbors, edges, recordLinkCount }
}

// One snapshot per consumer. No process-wide cache or chain of older workspace revisions.
export function knowledgeIndex() {
  let last: { inputs: Inputs; model: Model; evidence: string } | undefined
  return (...inputs: Inputs) => {
    // Validate the fresh response even if a caller reused the array for an approval edit.
    const evidence = JSON.stringify(inputs[1])
    const model =
      (last?.evidence === evidence ? patch(last.model, last.inputs, inputs) : undefined) ??
      knowledgeMap(...inputs)
    last = { inputs, model, evidence }
    return model
  }
}
