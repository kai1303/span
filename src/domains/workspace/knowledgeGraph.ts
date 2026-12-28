import { currentClaim, type Claim } from './knowledge.ts'
import type { RecordItem } from '../../workspace.ts'

export type Relation =
  | Claim['relation']
  | 'inProject'
  | 'hasParticipant'
  | 'sourcedFrom'
  | 'deployedTo'
  | 'affects'
  | 'causedBy'
  | 'fixes'

export type Relationship = {
  from: string
  relation: Relation
  to: string
  pattern?: Claim['pattern']
  aliases?: string[]
}

// Only explicit record IDs establish facts. Index both ends without reversing the assertion.
export function knowledgeGraph(items: RecordItem[], claims: Claim[] = []) {
  const records = new Map(items.map((row) => [row.id, row]))
  const index = new Map<string, Relationship[]>(items.map((row) => [row.id, []]))
  for (const row of records.values()) {
    function link(relation: Relation, to?: string) {
      if (!to || row.id === to || !records.has(to)) return
      const edge = { from: row.id, relation, to }
      index.get(row.id)!.push(edge)
      index.get(to)!.push(edge)
    }
    link('inProject', row.projectId)
    link('supports', row.objectiveId)
    link('ownedBy', row.owner)
    for (const id of new Set(row.people)) link('hasParticipant', id)
    const dependency = row.kind === 'risk' && row.category === 'Dependency'
    link(dependency ? 'dependsOn' : 'sourcedFrom', row.sourceId)
    for (const id of new Set(row.service?.dependencies)) link('dependsOn', id)
    link('deployedTo', row.deployment?.serviceId)
    link('fixes', row.deployment?.fixes)
    link('affects', row.incident?.serviceId)
    link('causedBy', row.incident?.causedBy)
  }

  for (const claim of claims) {
    if (!currentClaim(claim)) continue
    const { subjectId: from, objectId: to, relation, approved, pattern, definition } = claim
    if (!approved || !from || !to || from === to || !records.has(from) || !records.has(to)) continue
    if (
      relation === 'custom' &&
      (!pattern ||
        definition?.status !== 'certified' ||
        records.get(from)?.kind !== pattern.from ||
        records.get(to)?.kind !== pattern.to)
    )
      continue
    if (
      index
        .get(from)!
        .some(
          (e) =>
            e.from === from && e.to === to && e.relation === relation && e.pattern?.verb === pattern?.verb,
        )
    )
      continue
    const edge = { from, relation, to, ...(pattern ? { pattern, aliases: definition?.aliases } : {}) }
    index.get(from)!.push(edge)
    index.get(to)!.push(edge)
  }

  function edges(id: string) {
    return index.get(id) ?? []
  }

  // Breadth-first traversal keeps the shortest evidence path and terminates on cycles.
  function paths(root: string, depth: number, expand: (row: RecordItem) => boolean) {
    const visited = new Set([root])
    const queue = [{ id: root, path: [] as Relationship[] }]
    const results: { row: RecordItem; path: Relationship[] }[] = []
    if (depth < 1) return results
    for (const { id, path } of queue) {
      for (const edge of edges(id)) {
        const next = edge.from === id ? edge.to : edge.from
        if (visited.has(next)) continue
        visited.add(next)
        const row = records.get(next)!
        const steps = [...path, edge]
        results.push({ row, path: steps })
        if (steps.length < depth && expand(row)) queue.push({ id: next, path: steps })
      }
    }
    return results
  }
  return { records, edges, paths }
}
