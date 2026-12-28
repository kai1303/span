import { names, type RecordItem } from '../../../workspace.ts'
import { active, unresolved } from '../../delivery/domain.ts'
import type { Claim } from '../knowledge.ts'
import { conceptId } from '../knowledgeMap.ts'
import { graphSignature } from '../graphSchema.ts'
import type { Signal } from './briefingSignals.ts'

type Edge = { from: string; to: string; label: string; proof?: Claim }
export type ImpactPath = {
  id: string
  title: string
  kind: RecordItem['kind'] | 'api' | 'component'
  recordedCause?: boolean
  owner?: string
  ownerId?: string
  target?: string
  reason: string
  path: string[]
  // Preserve the identities of intermediate records when titles collide.
  ids: string[]
}
export type Impact = {
  roots: ImpactPath[]
  affected: ImpactPath[]
  reported?: string
  evidence: Claim[]
  cycle: boolean
  limited: boolean
}

export const openIncident = (r: RecordItem) =>
  r.kind === 'incident' &&
  r.incident?.environment === 'Production' &&
  r.incident.resolvedAt == null &&
  active(r)

// The caller supplies only visible records and current, approved, non-conflicting claims.
// Edges point from the potential cause to the work it can affect.
export function impactIndex(items: RecordItem[], claims: Claim[], today: string) {
  const rows = new Map(items.map((r) => [r.id, r]))
  const concepts = new Map<string, { title: string; kind: 'api' | 'component' }>()
  const title = (id: string) => rows.get(id)?.title ?? concepts.get(id)?.title ?? ''
  const incoming = new Map<string, Edge[]>()
  const outgoing = new Map<string, Edge[]>()
  const open = (row: RecordItem) =>
    row.kind === 'incident'
      ? openIncident(row)
      : row.kind === 'risk'
        ? unresolved(row, items) && (!row.projectId || active(rows.get(row.projectId) ?? row))
        : active(row)
  function add(from: string | undefined, to: string | undefined, label: string, proof?: Claim) {
    if (
      !from ||
      !to ||
      from === to ||
      (!rows.has(from) && !concepts.has(from)) ||
      (!rows.has(to) && !concepts.has(to))
    )
      return
    const edge = { from, to, label, proof }
    for (const [map, key] of [
      [incoming, to],
      [outgoing, from],
    ] as const) {
      const list = map.get(key) ?? []
      list.push(edge)
      map.set(key, list)
    }
  }
  for (const row of items) {
    if (!open(row)) continue
    const project = rows.get(row.projectId)
    if (project?.kind === 'project' && active(project)) {
      if (row.kind === 'risk') add(row.id, project.id, 'puts at risk')
      if (row.kind === 'commitment' || row.kind === 'issue') add(project.id, row.id, 'includes')
    }
    if (row.kind === 'risk' && row.category === 'Dependency' && row.sourceId) {
      const upstream = rows.get(row.sourceId)
      if (upstream?.kind === 'project' && upstream.status !== 'Completed') add(upstream.id, row.id, 'blocks')
    }
    if (row.kind === 'project' && row.objectiveId) {
      const objective = rows.get(row.objectiveId)
      if (objective?.kind === 'objective' && active(objective)) add(row.id, objective.id, 'supports')
    }
    if (row.kind === 'service')
      for (const id of row.service?.dependencies ?? []) {
        const service = rows.get(id)
        if (service?.kind === 'service' && active(service)) add(id, row.id, 'supports')
      }
    if (openIncident(row)) {
      const event = row.incident!
      const service = rows.get(event.serviceId)
      if (service?.kind === 'service' && active(service)) add(row.id, service.id, 'affects')
      const change = rows.get(event.causedBy ?? '')
      const deployed = change?.deployment
      if (
        change?.kind === 'deployment' &&
        deployed &&
        deployed.serviceId === event.serviceId &&
        deployed.environment === event.environment &&
        ['Deployed', 'Rolled back'].includes(deployed.outcome) &&
        deployed.at <= event.at
      )
        add(change.id, row.id, 'caused')
    }
  }
  // Match the graph's typed, canonical concept identity. A named service still requires a saved ID.
  function endpoint(id: string | undefined, kind: string, label: string) {
    const row = id && rows.get(id)
    if (row) return open(row) ? row.id : undefined
    if (kind !== 'api' && kind !== 'component') return
    const key = conceptId(kind, label)
    if (rows.has(key)) return
    concepts.set(key, { title: label, kind })
    return key
  }
  for (const c of claims) {
    if (c.relation === 'custom' && c.pattern) {
      const predicate = graphSignature(c.pattern)?.id
      if (predicate !== 'calls' && predicate !== 'exposes') continue
      const subject = endpoint(c.subjectId, c.pattern.from, c.canonicalSubject ?? c.subject)
      const object = endpoint(c.objectId, c.pattern.to, c.canonicalObject ?? c.object)
      if (predicate === 'calls') add(object, subject, 'is called by', c)
      else add(subject, object, 'exposes', c)
      continue
    }
    if (!c.subjectId || !c.objectId || !['dependsOn', 'blockedBy'].includes(c.relation)) continue
    const subject = rows.get(c.subjectId),
      object = rows.get(c.objectId)
    if (!subject || !object || !open(subject) || !open(object)) continue
    add(object.id, subject.id, c.relation === 'blockedBy' ? 'blocks' : 'supports', c)
  }

  function reason(row: RecordItem, edge: Edge) {
    if (edge.label === 'caused') return 'Recorded cause'
    if (openIncident(row)) return 'Active production incident'
    if (edge.proof?.relation === 'blockedBy') return 'Reported blocker'
    if (row.kind === 'risk') return row.category === 'Dependency' ? 'Open dependency' : 'Open risk'
    if (row.status === 'Canceled') return 'Upstream project canceled'
    if (row.target && row.target < today) return 'Missed target'
    if (row.kind === 'project' && ['At risk', 'Off track'].includes(row.health ?? ''))
      return 'Project marked ' + row.health?.toLowerCase()
    if (edge.label === 'blocks') return 'Open upstream dependency'
    const dependent = rows.get(edge.to)!
    if (
      edge.proof?.relation === 'dependsOn' &&
      row.kind === 'project' &&
      row.target &&
      dependent?.target &&
      dependent.kind !== 'risk' &&
      row.target > dependent.target
    )
      return 'Upstream target falls after the dependent deadline'
  }

  // Cross-edges between two branches can close a cycle outside the shortest paths.
  function circular(seen: Set<string>) {
    const stack = new Set<string>(),
      done = new Set<string>()
    function visit(id: string): boolean {
      if (done.has(id)) return false
      if (stack.has(id)) return true
      stack.add(id)
      for (const edge of outgoing.get(id) ?? []) if (seen.has(edge.to) && visit(edge.to)) return true
      stack.delete(id)
      done.add(id)
      return false
    }
    for (const id of seen) if (visit(id)) return true
    return false
  }
  return function analyze(signal: Signal): Impact | undefined {
    if (signal.category !== 'Risk' && signal.category !== 'Commitment') return
    const link = signal.claims.find((c) => c.relation === 'blockedBy')
    const reported = link && !link.objectId ? link.object : undefined
    const anchor = signal.records[0]
    const impact: Impact = { roots: [], affected: [], evidence: [], reported, cycle: false, limited: false }
    if (!anchor || (signal.context === 'Blocked' && !link?.subjectId)) {
      if (link) impact.reported = link.object
      return impact.reported ? impact : undefined
    }
    const evidence = new Map<string, Claim>()
    function walk(up: boolean) {
      const seen = new Set([anchor.id])
      const queue: { id: string; edges: Edge[]; ids: string[] }[] = [
        { id: anchor.id, edges: [], ids: [anchor.id] },
      ]
      const paths: ImpactPath[] = []
      const intermediate = new Set<string>()
      for (const current of queue) {
        for (const edge of (up ? incoming : outgoing).get(current.id) ?? []) {
          const id = up ? edge.from : edge.to
          if (seen.has(id)) continue
          // The project's own tasks are inputs to the forecast, not downstream consequences.
          const scopeTask =
            signal.forecast &&
            !up &&
            current.edges.length === 0 &&
            edge.label === 'includes' &&
            rows.get(id)?.kind === 'issue'
          if (scopeTask && !outgoing.has(id)) continue
          if (current.edges.length >= 8 || seen.size >= 160) {
            impact.limited = true
            continue
          }
          seen.add(id)
          const edges = up ? [edge, ...current.edges] : [...current.edges, edge]
          const ids = up ? [id, ...current.ids] : [...current.ids, id]
          queue.push({ id, edges, ids })
          const row = rows.get(id)
          const node = row ?? concepts.get(id)!
          const why = up
            ? row && reason(row, edge)
            : edge.label === 'includes'
              ? 'Linked work'
              : edge.label === 'blocks'
                ? 'Blocked dependency'
                : edge.label === 'affects'
                  ? 'Incident on service'
                  : edges.length === 1
                    ? 'Direct exposure'
                    : 'Indirect exposure'
          if (!why || scopeTask) continue
          if (up) for (const middle of current.ids) intermediate.add(middle)
          for (const e of edges) if (e.proof) evidence.set(e.proof.id, e.proof)
          const path = [title(ids[0]), ...edges.map((e) => e.label + ' ' + title(e.to))]
          paths.push({
            id,
            title: node.title,
            kind: node.kind,
            recordedCause: edge.label === 'caused' && edges.length === 1,
            ownerId: row?.owner,
            owner: rows.get(row?.owner ?? '')?.title,
            target: row?.target || undefined,
            reason:
              edge.label === 'caused' && edges.length > 1 ? 'Deployment linked to upstream incident' : why,
            path,
            ids,
          })
        }
      }
      if (seen.size > 1) impact.cycle ||= circular(seen)
      return up ? paths.filter((p) => !intermediate.has(p.id)) : paths
    }
    impact.roots = walk(true)
    const finish = signal.forecast?.kind === 'delay' && signal.forecast.projected
    const exposed = (p: ImpactPath) =>
      !!finish && (p.kind === 'project' || p.kind === 'commitment') && !!p.target && p.target < finish
    impact.affected = walk(false)
    for (const p of impact.affected)
      if (exposed(p)) p.reason += ' · Due before the projected finish on ' + finish
    impact.affected.sort(
      (a, b) =>
        Number(exposed(b)) - Number(exposed(a)) ||
        Number(b.kind === 'commitment') - Number(a.kind === 'commitment') ||
        (a.target || '~').localeCompare(b.target || '~') ||
        a.ids.length - b.ids.length ||
        a.title.localeCompare(b.title),
    )
    impact.evidence = [...evidence.values()]
    return impact.affected.length || impact.roots.length || impact.reported || impact.limited || impact.cycle
      ? impact
      : undefined
  }
}

export function impactSummary(impact: Impact) {
  const count = impact.affected.length
  const owners = new Set(impact.affected.flatMap((r) => (r.owner && r.ownerId ? [r.ownerId] : [])))
  return [
    count ? count + (impact.limited ? '+' : '') + ' at risk' : '',
    owners.size ? owners.size + ' owner' + (owners.size === 1 ? '' : 's') : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

export function impactLabel(path: ImpactPath) {
  const kind = path.kind === 'api' ? 'API' : path.kind === 'component' ? 'Component' : names[path.kind]
  return [kind.charAt(0).toUpperCase() + kind.slice(1), path.owner, path.target].filter(Boolean).join(' · ')
}

export function signalEvidence(signal: Signal) {
  return [...new Map([...signal.claims, ...(signal.impact?.evidence ?? [])].map((c) => [c.id, c])).values()]
}
