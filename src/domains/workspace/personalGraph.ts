import { names, type RecordItem } from '../../workspace.ts'
import { hiringReferences, type HiringReference } from '../hiring/graphReferences.ts'
import { isOneOnOne } from '../people/domain.ts'
import { knowledgeGraph } from './knowledgeGraph.ts'
import {
  branches,
  finishMap,
  recordDomain,
  relationshipLabels,
  type Connection,
  type Entry,
  type knowledgeMap,
} from './knowledgeMap.ts'

// Only the local Knowledge page gets this layer. Private rows never enter the
// evidence resolver, engineering projections, search service or agent graph.
export function personalGraph(
  base: ReturnType<typeof knowledgeMap>,
  items: RecordItem[],
  hiring: HiringReference[] = hiringReferences(items),
) {
  const hidden = items.filter(
    (row) => row.kind !== 'candidate' && row.kind !== 'position' && !base.entries.has(row.id),
  )
  if (!hidden.length && !hiring.length) return base
  const entries = new Map(base.entries)
  const neighbors = new Map(base.neighbors)
  const links = base.links.slice()
  const ordinals = new Map<string, number>()
  // Stable across snapshot reordering. Never derive labels from titles, names or IDs.
  for (const row of [...hidden, ...hiring].sort((a, b) => a.id.localeCompare(b.id))) {
    const { id, kind } = row
    const type = names[kind]
    const name = 'title' in row && isOneOnOne(row) ? '1:1' : type
    const ordinal = (ordinals.get(name) ?? 0) + 1
    ordinals.set(name, ordinal)
    entries.set(id, {
      id,
      type,
      privateKind: kind,
      label: 'Private ' + name + ' · ' + ordinal,
      group: recordDomain(kind),
      branch: branches[kind],
    })
    neighbors.set(id, [])
  }
  function append(id: string, other: string, label: string) {
    const list = neighbors.get(id)!
    if (list === base.neighbors.get(id)) neighbors.set(id, [...list, { id: other, label }])
    else list.push({ id: other, label })
  }
  function connect(from: string, to: string, labels: Connection['labels'], relation: Connection['relation']) {
    links.push({ from, to, labels, relation, evidence: [] })
    append(from, to, labels[0])
    append(to, from, labels[1])
  }
  const graph = knowledgeGraph(items)
  for (const row of hidden) {
    for (const { from, to, relation } of graph.edges(row.id)) {
      if (from === row.id || base.entries.has(from)) connect(from, to, relationshipLabels[relation], relation)
    }
  }
  for (const { kind, id, positionId, memberId } of hiring) {
    if (kind !== 'candidate') continue
    if (positionId && entries.get(positionId)?.privateKind === 'position')
      connect(id, positionId, ['Applied for', 'Applicant'], 'custom')
    if (memberId && entries.get(memberId)?.row?.kind === 'person')
      connect(id, memberId, ['Joined as', 'Hired from'], 'custom')
  }
  return finishMap({
    entries,
    neighbors,
    links,
    claims: base.claims,
    edges: base.edges,
    recordLinkCount: base.recordLinkCount,
    infrastructure: base.infrastructure,
    recoveryEnvironments: base.recoveryEnvironments,
  })
}

// Remote hits keep their own ordinals. Append local matches after the last
// indexed hit, including when a page straddles that boundary.
export function privateMatches(nodes: Entry[], query: string, domain?: string, branch?: string) {
  const words = query.toLowerCase().replace(/["“”]/g, '').split(/\s+/).filter(Boolean)
  return nodes.filter((node) => {
    if (!node.privateKind || (domain && node.group !== domain) || (branch && node.branch !== branch))
      return false
    const text = [node.label, node.branch, node.type, node.group].join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  })
}
