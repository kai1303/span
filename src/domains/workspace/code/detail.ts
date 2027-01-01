import { overviewSize } from './scope.ts'
import { project, trace, type Model, type Entry } from './projection.ts'
import type { architectureMap } from './architectureMap'
import type { MapLink } from '../../../design-system/radialLayout'

export function descend(path: string[], id: string) {
  const previous = path.indexOf(id)
  return previous < 0 ? [...path, id] : path.slice(0, previous + 1)
}

// A concept or module retains its immediate peers and adds implementation
// evidence. Containment is different from a call or a dependency.
function includeSymbols(
  model: Model,
  center: string,
  peers: {
    nodes: { id: string; label: string; group: string; branch: string; color: string }[]
    links: MapLink[]
  },
  rows: Entry[],
  total = peers.nodes.length,
  domainModel = false,
) {
  // Reserve places for symbols even when the module has hundreds of importers.
  const limit = 60 - Math.min(12, rows.length)
  const peersShown = peers.nodes.slice(0, limit)
  const ids = new Set(peersShown.map((n) => n.id))
  const count = Math.min(rows.length, 60 - peersShown.length)
  const symbols = project(model, rows.slice(0, count), undefined, trace(model), false)
  const links: MapLink[] = [
    ...peers.links.filter((l) => ids.has(l.from) && ids.has(l.to)),
    ...symbols.nodes.map((n, i) => ({
      from: center,
      to: n.id,
      labels: domainModel
        ? ([i === 0 ? 'Declared by' : 'Supporting evidence', 'Evidence for'] as const)
        : (['Implemented by', 'Implements'] as const),
    })),
  ]
  const nodes = [
    ...peersShown,
    ...symbols.nodes.map((node, i) => ({
      ...node,
      group: 'Symbols',
      color: '#72c1eb',
      label: domainModel && i === 0 ? node.label + ' · ' + rows[i].symbol!.kind : node.label,
    })),
  ]
  return {
    nodes,
    links,
    total: total + rows.length,
    emphasis: { ids: new Set(nodes.map((n) => n.id)), links: new Set(links) },
  }
}

export function conceptDetail(
  model: Model,
  map: ReturnType<typeof architectureMap>,
  index: number,
  evidence: number[],
) {
  const center = String(index)
  const links = map.links.filter((l) => l.from === center || l.to === center)
  // Keep the center and the most recently discovered connections in view,
  // even when the concept has more peers than fit in the graph.
  const keys = new Set([center, ...links.map((l) => (l.from === center ? l.to : l.from)).reverse()])
  const nodes = [...keys].slice(0, overviewSize).map((id) => map.nodes[Number(id)])
  return includeSymbols(
    model,
    center,
    { nodes, links },
    evidence.map((id) => map.symbols.get(id)!),
    keys.size,
    map.nodes[index].group === 'Domain model',
  )
}

export function codeDetail(model: Model, entry: Entry, impact: boolean, connections = trace(model, entry)) {
  const map = project(model, [entry], entry, connections, impact)
  if (impact) return map
  const links = map.links.filter((l) => l.from === entry.id || l.to === entry.id)
  if (entry.symbol) {
    const nodes = map.nodes.map((node) =>
      node.id === entry.id
        ? node
        : {
            ...node,
            group: entry.targets.includes(node.id) ? 'Calls' : 'Called by',
            color: entry.targets.includes(node.id) ? '#65cdb2' : '#af9bfc',
          },
    )
    return { ...map, nodes, links }
  }
  const members = model.members.get(entry.id) ?? []
  return includeSymbols(model, entry.id, { nodes: map.nodes, links }, members, map.total)
}

// Discoveries on a symbol are semantic neighbors. Keep them separate from
// the call graph and never use them for impact analysis.
export function symbolDiscoveries(
  detail: ReturnType<typeof codeDetail>,
  map: ReturnType<typeof architectureMap>,
  center: string,
  peers: number[],
) {
  const nearby = peers.slice(0, 12).map((id) => {
    const node = map.nodes[id]
    return node.group === 'Domain model'
      ? { ...node, label: node.label + ' · Model' }
      : { ...node, group: 'Discoveries' }
  })
  const nodes = [...detail.nodes.slice(0, 60 - nearby.length), ...nearby]
  const ids = new Set(nodes.map((n) => n.id))
  const links: MapLink[] = [
    ...detail.links.filter((l) => ids.has(l.from) && ids.has(l.to)),
    ...nearby.map((node) => ({
      from: center,
      to: node.id,
      labels:
        node.group === 'Domain model'
          ? (['Model (inferred)', 'Evidence for'] as const)
          : (['Related concept (inferred)', 'Related symbol (inferred)'] as const),
    })),
  ]
  return { nodes, links, total: detail.total + peers.length, emphasis: { ids, links: new Set(links) } }
}
