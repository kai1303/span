import { changeImpact } from './graph.ts'
import type { FlowFocus } from '../../../design-system/mapFlow'
import type { MapLink } from '../../../design-system/radialLayout'
import type { architectureMap } from './architectureMap'
import type { Architecture, Relation } from './understanding'

// A.field refers to B, so a change to B may affect A. Only use relationships
// backed by a field on the model's primary declaration, across the full map.
export function modelImpact(graph: Architecture, map: ReturnType<typeof architectureMap>, root: number) {
  const incoming = new Map<string, string[]>()
  const references = new Map<string, Relation>()
  for (const link of graph.links) {
    const { from, to, field } = link
    if (!field || !map.modules.has(from) || !map.modules.has(to)) continue
    const declaration = map.symbols.get(graph.nodes[from].evidence[0])
    if (!declaration?.symbol?.fields?.some((f) => f.name === field)) continue
    const list = incoming.get(String(to)) ?? []
    list.push(String(from))
    incoming.set(String(to), list)
    references.set(from + '/' + to, link)
  }
  const chains = new Map<number, Relation[]>()
  const rows = changeImpact(incoming, String(root)).map(({ path, distance, via }) => {
    const id = Number(path)
    const link = references.get(path + '/' + via)!
    const chain = [...(chains.get(Number(via)) ?? []), link]
    chains.set(id, chain)
    return { id, distance, link, chain, module: map.modules.get(id)!, name: graph.nodes[id].name }
  })
  const direct = rows.filter((row) => row.distance === 1)
  const indirect = rows.slice(direct.length)
  const modules = new Set(rows.map((row) => row.module))
  return { root, rows, direct, indirect, modules }
}

// Keep a connected prefix of the shortest-path tree. The inspector includes
// all distances, even when the graph has no more room for readable columns.
export function impactMap(map: ReturnType<typeof architectureMap>, result: ReturnType<typeof modelImpact>) {
  const root = String(result.root)
  const visible = result.rows.slice(0, 59).filter((row) => row.distance <= 4)
  const stages = ['Change', 'Direct', '2 hops', '3 hops', '4 hops'].slice(
    0,
    1 + (visible.at(-1)?.distance ?? 0),
  )
  const stageById = new Map([[root, 0]])
  const relations = new Map<string, string>()
  const links: MapLink[] = visible.map(({ id, distance, link, module }) => {
    stageById.set(String(id), distance)
    relations.set(String(id), module)
    return { from: String(link.to), to: String(id), labels: ['via .' + link.field, 'via .' + link.field] }
  })
  const nodes = Array.from(stageById, ([id, distance]) => ({
    ...map.nodes[Number(id)],
    group: stages[distance],
    color: distance === 0 ? '#efad75' : distance === 1 ? '#af9bfc' : '#65cdb2',
  }))
  const flow: FlowFocus | undefined = links.length
    ? {
        title: 'Impact of ' + map.nodes[result.root].label,
        ids: [root],
        stages,
        stageById,
        relations,
        cascade: true,
      }
    : undefined
  const emphasis = {
    ids: new Set(stageById.keys()),
    links: new Set(links),
    labels: new Map(nodes.slice(1).map((n) => [n.id, n.label])),
  }
  return { root: result.root, nodes, links, flow, emphasis, total: result.rows.length + 1, visible }
}
