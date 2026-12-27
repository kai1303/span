import { tone, type Link, type Plot, type Item } from './model.ts'
export type Vertex = { id: string; label: string; detail?: string; color?: string; open?: Item['open'] }
export function network(nodes: Vertex[], edges: Link[]): Plot {
  const unique = new Map(nodes.map((n) => [n.id, n]))
  const links = edges.filter((e) => e.from !== e.to && unique.has(e.from) && unique.has(e.to))
  const edgesById = new Map([...unique.keys()].map((id) => [id, [] as string[]]))
  const levels = new Map([...unique.keys()].map((id) => [id, 0]))
  for (const { from, to } of links) {
    edgesById.get(from)!.push('→ ' + unique.get(to)!.label)
    edgesById.get(to)!.push('← ' + unique.get(from)!.label)
  }
  // Bound the layout even for graphs containing cycles.
  for (let pass = 0; pass < Math.min(6, unique.size); pass++) {
    let changed = false
    for (const { from, to } of links) {
      const next = levels.get(from)! + 1
      if (next < Math.min(7, unique.size) && levels.get(to)! < next) {
        levels.set(to, next)
        changed = true
      }
    }
    if (!changed) break
  }
  const lanes = new Map<number, Vertex[]>()
  unique.forEach((n) => {
    const rank = levels.get(n.id)!
    const lane = lanes.get(rank) ?? []
    lane.push(n)
    lanes.set(rank, lane)
  })
  const items: Item[] = []
  for (const [level, lane] of lanes) {
    lane.forEach((node, i) => {
      const rows = edgesById.get(node.id)!
      const pos = i - (lane.length - 1) / 2
      items.push({
        id: node.id,
        label: node.label,
        tag: node.label,
        color: node.color ?? tone(level),
        open: node.open,
        value: rows.length + ' link' + (rows.length === 1 ? '' : 's'),
        note: node.detail,
        rows,
        faces: [],
        anchor: [level * 4.7, Math.sin(level * 2) * 0.8 + pos * 1.85, Math.cos(level * 1.9) + pos * 1.1],
      })
    })
  }
  return {
    kind: 'network',
    items,
    links,
    summary:
      items.length +
      (items.length === 1 ? ' node · ' : ' nodes · ') +
      links.length +
      (links.length === 1 ? ' link' : ' links'),
    keys: items.map(({ label, id, color }) => ({ label, id, color })),
  }
}
