import { scope, overviewSize } from './scope.ts'
import type { MapLink } from '../../../design-system/radialLayout'
import type { Entry, Model } from './projection'
import type { Architecture, Relation } from './understanding'

export const colors = {
  Domain: '#af9bfc',
  'Domain model': '#efad75',
  Workflow: '#65cdb2',
  Service: '#72c1eb',
  Data: '#f2b474',
  Infrastructure: '#e58bb6',
}
export function architectureMap(graph: Architecture, model: Model) {
  const symbols = new Map(model.layers.Symbols.map((entry) => [entry.symbol!.id, entry]))
  const modules = new Map<number, string>()
  const owners = new Map<number, Entry>()
  const modelsBySymbol = new Map<number, number[]>()
  graph.nodes.forEach((n, id) => {
    if (n.kind === 'Domain model') {
      const entry = symbols.get(n.evidence[0])
      const owner = entry && model.entries.get('module:' + entry.folder)
      if (owner) {
        modules.set(id, owner.name)
        owners.set(id, owner)
      }
      for (const symbol of n.evidence) {
        const peers = modelsBySymbol.get(symbol) ?? []
        peers.push(id)
        modelsBySymbol.set(symbol, peers)
      }
    }
  })
  const nodes = graph.nodes.map((n, i) => ({
    id: String(i),
    label: n.name,
    group: n.kind,
    branch: n.name,
    color: colors[n.kind],
  }))
  const links: MapLink[] = graph.links.map((l) => ({
    from: String(l.from),
    to: String(l.to),
    labels: [l.relation, '← ' + l.relation],
  }))
  function support(link: Relation) {
    if ([link.from, link.to].some((id) => graph.nodes[id].kind === 'Domain model'))
      return 'Inferred model relationship'
    const dest = graph.nodes[link.to].evidence.map((id) => symbols.get(id)!)
    const src = graph.nodes[link.from].evidence.map((id) => symbols.get(id)!)
    if (src.some((s) => dest.some((t) => s.targets.includes(t.id)))) return 'Direct call'
    if (src.some((s) => dest.some((t) => s.file!.imports.includes(t.file!.path)))) return 'File import'
    return 'Inferred'
  }
  const across = (from: number, to: number) =>
    modules.has(from) && modules.has(to) && modules.get(from) !== modules.get(to)
  const crossIds = new Set(graph.links.flatMap((l) => (across(l.from, l.to) ? [l.from, l.to] : [])))
  return { nodes, links, symbols, support, modelsBySymbol, modules, owners, across, crossIds }
}

// Collapse model relationships before applying the renderer's node limit.
// A chord joins two modules once, including when the relationship is mutual.
export function moduleOverview(map: ReturnType<typeof architectureMap>, model: Model) {
  const groups = new Map<string, { models: string[]; internal: number; incoming: number; outgoing: number }>()
  for (const [id, owner] of map.owners) {
    const group = groups.get(owner.id) ?? { models: [], internal: 0, incoming: 0, outgoing: 0 }
    group.models.push(map.nodes[id].label)
    groups.set(owner.id, group)
  }
  const pairs = new Map<string, MapLink>()
  const counts = new Map<MapLink, number>()
  let across = 0
  for (const link of map.links) {
    const from = map.owners.get(Number(link.from))?.id
    const to = map.owners.get(Number(link.to))?.id
    if (!from || !to) continue
    if (from === to) {
      groups.get(from)!.internal++
      continue
    }
    across++
    groups.get(from)!.outgoing++
    groups.get(to)!.incoming++
    const key = JSON.stringify([from, to].sort())
    const pair = pairs.get(key) ?? { from, to }
    pairs.set(key, pair)
    counts.set(pair, (counts.get(pair) ?? 0) + 1)
  }
  const nodes = model.layers.Modules.filter((m) => groups.has(m.id))
    .slice(0, 180)
    .map((m) => ({
      id: m.id,
      label: m.name + ' · ' + groups.get(m.id)!.models.length,
      branch: m.name,
      group: 'Modules',
      color: model.groups.get(m.folder)!,
    }))
  const ids = new Set(nodes.map((n) => n.id))
  const links = [...pairs.values()].filter((l) => ids.has(l.from) && ids.has(l.to))
  const labels = new Map(nodes.map((n) => [n.id, n.label]))
  const colors = new Map(nodes.map((n) => [n.id, n.color]))
  const descriptions = new Map(
    nodes.map(({ id }) => {
      const { models, internal, incoming, outgoing } = groups.get(id)!
      return [
        id,
        models.length +
          (models.length === 1 ? ' model' : ' models') +
          ' · ' +
          internal +
          ' internal · ' +
          incoming +
          ' incoming · ' +
          outgoing +
          ' outgoing',
      ]
    }),
  )
  return {
    nodes,
    links,
    groups,
    counts,
    across,
    emphasis: { ids, labels, colors, descriptions, links: new Set(links) },
  }
}

export function highlight(links: MapLink[], selection: number[], neighbors: boolean) {
  if (!selection.length) return
  const selected = new Set(selection.map(String))
  const ids = new Set(selected)
  const marked = new Set<MapLink>()
  for (const link of links) {
    if (
      neighbors
        ? selected.has(link.from) || selected.has(link.to)
        : selected.has(link.from) && selected.has(link.to)
    ) {
      marked.add(link)
      ids.add(link.from)
      ids.add(link.to)
    }
  }
  return { ids, links: marked }
}

export function overviewMap(
  graph: Architecture,
  map: ReturnType<typeof architectureMap>,
  priority: number[],
) {
  const { ids, links } = scope(graph, priority)
  const visible = new Set(links)
  return {
    nodes: map.nodes.filter((n) => ids.has(Number(n.id))),
    links: map.links.filter((_, i) => visible.has(graph.links[i])),
  }
}

export function answerContext(
  graph: Architecture,
  model: Model,
  selected: number | undefined,
  question = '',
) {
  const { symbols, support } = architectureMap(graph, model)
  const query = question.toLowerCase()
  const matches = graph.nodes.flatMap((n, id) => (query.includes(n.name.toLowerCase()) ? [id] : []))
  const priority = selected === undefined ? matches : [selected, ...matches]
  const { ids, links: edges } = scope(graph, priority)
  const nodes = Array.from(ids, (id) => {
    const { name, kind, summary, evidence, confirmed } = graph.nodes[id]
    return {
      id,
      name,
      kind,
      summary: summary.slice(0, 100),
      confirmed,
      symbols: evidence.slice(0, 2).map((k) => symbols.get(k)!.name.slice(0, 38)),
    }
  })
  const links = edges.map((l) => [l.from, l.relation, l.to, support(l), l.confidence])
  const context = {
    page: 'Code intelligence',
    selected,
    nodes,
    links,
    partial: graph.nodes.length > overviewSize || graph.links.length > links.length,
  }
  if (JSON.stringify(context).length > 11400) {
    for (const n of nodes) {
      n.summary = ''
      n.symbols = []
    }
    while (links.length && JSON.stringify(context).length > 11400) {
      links.pop()
      context.partial = true
    }
  }
  return context
}

// Filter the complete saved map before zooming. Keep the original concept IDs
// for evidence, edits and additive discoveries, including isolated models.
export function domainMap(
  map: ReturnType<typeof architectureMap>,
  focus?: number,
  scope?: ReadonlySet<number>,
  crossOnly = false,
) {
  const models = map.nodes.filter(
    (node) => node.group === 'Domain model' && (!scope || scope.has(Number(node.id))),
  )
  const ids = new Set(models.map((node) => node.id))
  const center = String(focus)
  const edges = map.links.filter(
    (link) =>
      ids.has(link.from) &&
      ids.has(link.to) &&
      (!crossOnly || map.across(Number(link.from), Number(link.to))) &&
      (focus === undefined || link.from === center || link.to === center),
  )
  // The network layout has 180 slots. Keep the focused model and newest neighbors.
  const keys = new Set(
    focus === undefined ? ids : [center, ...edges.flatMap((link) => [link.from, link.to]).reverse()],
  )
  const visible = new Set([...keys].slice(0, 180))
  const nodes = models.filter((node) => visible.has(node.id))
  const links = edges.filter((link) => visible.has(link.from) && visible.has(link.to))
  const labels = new Map(nodes.filter((n) => n.id !== center).map((n) => [n.id, n.label]))
  return {
    nodes,
    links,
    total: keys.size,
    relationshipCount: edges.length,
    emphasis: { ids: visible, links: new Set(links), labels },
  }
}
