import type { MapLink } from '../../../design-system/radialLayout'
import type { FlowFocus } from '../../../design-system/mapFlow'
import type { architectureMap } from './architectureMap'
import type { Model, Entry } from './projection'
import type { Architecture } from './understanding'

// Module ownership fixes the columns. Preserve the original link direction and
// source evidence even for a right-to-left or reciprocal relationship.
export function moduleFlow(
  graph: Architecture,
  map: ReturnType<typeof architectureMap>,
  model: Model,
  left: Entry,
  right: Entry,
) {
  const stages = [left.name, right.name]
  const title = stages.join(' ↔ ')
  const stageById = new Map<string, number>()
  const relations = new Map<string, string>()
  const neighbors = new Map<string, string[]>()
  const evidence = graph.links.filter((l) => {
    const a = map.owners.get(l.from)
    const b = map.owners.get(l.to)
    return a !== b && ((a?.id === left.id && b?.id === right.id) || (a?.id === right.id && b?.id === left.id))
  })
  const links: MapLink[] = evidence.map((l) => {
    const from = String(l.from)
    const to = String(l.to)
    for (const id of [from, to]) {
      stageById.set(id, map.owners.get(Number(id))!.id === left.id ? 0 : 1)
      const peers = neighbors.get(id) ?? []
      peers.push(id === from ? to : from)
      neighbors.set(id, peers)
    }
    const labels = [l.relation + ' →', '← ' + l.relation] as const
    const caption = labels[stageById.get(from)!]
    for (const id of [from, to]) {
      if (neighbors.get(id)!.length === 1) relations.set(id, caption)
      else relations.delete(id)
    }
    return { from, to, labels }
  })
  // Keep related endpoints together before the layout orders the other column.
  const ranks = new Map<string, number>()
  for (const [id, peers] of neighbors) {
    ranks.set(id, peers.reduce((sum, peer) => sum + Number(peer), 0) / peers.length)
  }
  const leftColor = model.groups.get(left.folder)!
  const rightColor = model.groups.get(right.folder)!
  const colors = [
    leftColor,
    rightColor !== leftColor ? rightColor : leftColor === '#af9bfc' ? '#65cdb2' : '#af9bfc',
  ]
  const nodes = map.nodes
    .filter((n) => stageById.has(n.id))
    .map((n) => {
      const stage = stageById.get(n.id)!
      return { ...n, group: stages[stage], color: colors[stage] }
    })
    .sort((a, b) => ranks.get(a.id)! - ranks.get(b.id)!)
  const ids = new Set(nodes.map((n) => Number(n.id)))
  const flow: FlowFocus = { ids: [], title, stages, stageById, relations }
  const emphasis = {
    ids: new Set(stageById.keys()),
    links: new Set(links),
    labels: new Map(nodes.map((n) => [n.id, n.label])),
  }
  return {
    nodes,
    links,
    ids,
    flow,
    evidence,
    emphasis,
    title,
    relationshipCount: links.length,
    total: ids.size,
  }
}
