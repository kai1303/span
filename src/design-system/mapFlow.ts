import type { MapLink, MapNode } from './radialLayout.ts'

export type FlowFocus = {
  ids: string[]
  title: string
  relations: Map<string, string>
}

type Port = { index: number; other: string; weight: number; start: boolean }
type Block = {
  id: string
  level: number
  left: Port[]
  right: Port[]
  weight: number
  x: number
  y: number
  angle: number
  size: number
  room: number
  label: boolean
}

// Shortest distance from the focus defines the columns. A link within the same
// layer loops back to a separate port, so cycles don't need duplicate nodes.
export function mapFlow(
  nodes: MapNode[],
  links: MapLink[],
  focus: FlowFocus,
  width: number,
  height: number,
  unit: number,
) {
  const adjacent = new Map(nodes.map((n) => [n.id, [] as string[]]))
  for (const { from, to } of links) {
    adjacent.get(from)?.push(to)
    adjacent.get(to)?.push(from)
  }
  const levels = new Map<string, number>()
  function visit(roots: string[], start: number) {
    const queue = [...roots]
    for (const id of queue) levels.set(id, start)
    for (const id of queue) {
      for (const neighbor of adjacent.get(id) ?? []) {
        if (levels.has(neighbor)) continue
        levels.set(neighbor, levels.get(id)! + 1)
        queue.push(neighbor)
      }
    }
  }
  visit(focus.ids, 0)
  const separate = new Set(nodes.filter((n) => !levels.has(n.id)).map((n) => n.id))
  const limit = width < 520 ? 3 : 4
  const last = Math.min(limit, Math.max(1, ...levels.values()))
  // Disconnected components keep their own links and never get a synthetic
  // edge to the focus. Spread them out if the selected node is isolated.
  for (const id of separate) {
    if (!levels.has(id)) visit([id], adjacent.get(id)?.length ? 1 : last)
  }
  const positions = new Map<string, Block>()
  const columns: Block[][] = []
  for (const { id } of nodes) {
    const level = Math.min(limit, levels.get(id)!)
    const block: Block = {
      id,
      level,
      left: [],
      right: [],
      weight: 1,
      x: 0,
      y: 0,
      angle: 0,
      size: 0,
      room: 0,
      label: false,
    }
    positions.set(id, block)
    ;(columns[level] ??= []).push(block)
  }
  const end = columns.length - 1
  const lanes = links.map(({ from, to }, index) => {
    const a = positions.get(from)!,
      b = positions.get(to)!
    const direct = a.level === 0 || b.level === 0
    const loop = a.level === b.level
    const weight = loop ? 0.54 : direct ? 2.25 : 1
    const side = (n: Block, m: Block) => (n.level < m.level || (loop && n.level !== end) ? n.right : n.left)
    side(a, b).push({ index, other: to, weight, start: true })
    side(b, a).push({ index, other: from, weight, start: false })
    return { direct, loop, weight, from: 0, to: 0, width: 0, d: '' }
  })
  const weight = (ports: Port[]) => ports.reduce((sum, p) => sum + p.weight, 0)
  const usable = Math.max(1, height - 54)
  let thickness = 10
  for (const col of columns) {
    if (!col) continue
    for (const b of col) b.weight = Math.max(1, weight(b.left), weight(b.right))
    const space = Math.min(usable * 0.38, col.length * 4)
    thickness = Math.min(thickness, (usable - space) / col.reduce((sum, b) => sum + b.weight, 0))
  }
  const compact = width < 520
  const left = compact ? 15 : Math.min(134, width * 0.155)
  const right = compact ? width - 18 : width - Math.min(152, width * 0.146)
  const gap = (right - left) / Math.max(1, end)
  const x = (level: number) => ((end ? left + level * gap : width / 2) - width / 2) * unit
  const headers = columns.map((col, i) => {
    const other = col.every((b) => separate.has(b.id))
    const distance = i === limit && Math.max(...levels.values()) > limit ? i + '+ steps' : i + ' steps'
    const label = other ? 'Other' : i === 0 ? focus.title : i === 1 ? 'Direct' : distance
    const room = i === 0 && !compact ? left - 12 : gap - 8
    const chars = Math.max(3, Math.floor(room / 6))
    return { x: x(i), label: label.length > chars ? label.slice(0, chars - 1) + '…' : label }
  })
  const order = [...new Set(focus.relations.values())]
  const group = (b: Block) => order.indexOf(focus.relations.get(b.id) ?? '')
  // Order each successive layer by the vertical center of its incoming links.
  for (const [level, col] of columns.entries()) {
    if (!col) continue
    const rank = (b: Block) => {
      const parents = b.left.filter((p) => positions.get(p.other)!.level < level)
      return parents.length
        ? parents.reduce((sum, p) => sum + positions.get(p.other)!.y, 0) / parents.length
        : Infinity
    }
    col.sort(
      (a, b) =>
        Number(separate.has(a.id)) - Number(separate.has(b.id)) ||
        (level === 1 ? group(a) - group(b) : 0) ||
        rank(a) - rank(b),
    )
    const spacing = Math.min(
      80,
      (usable - col.reduce((sum, b) => sum + b.weight * thickness, 0)) / col.length,
    )
    const total = col.reduce((sum, b) => sum + b.weight * thickness + spacing, 0)
    let cursor = 12 - total / 2
    for (const b of col) {
      b.x = x(level)
      b.size = b.weight * thickness * unit
      b.room = b.size + spacing * unit
      b.y = cursor * unit + b.room / 2
      cursor += b.room / unit
    }
    // Prioritize hubs, keeping every small bar independently selectable.
    const labels: number[] = []
    for (const b of [...col].sort((a, b) => b.weight - a.weight)) {
      if (compact && level !== 1) continue
      const dense = level > 1 && col.length * 15 > usable
      if (dense && level !== end && b.weight < 2) continue
      const separation = dense && level === end ? 28 : 15
      if (labels.every((y) => Math.abs(y - b.y) >= separation * unit)) {
        b.label = true
        labels.push(b.y)
      }
    }
  }
  for (const b of positions.values()) {
    for (const ports of [b.left, b.right]) {
      ports.sort((a, c) => positions.get(a.other)!.y - positions.get(c.other)!.y)
      let cursor = b.y - (weight(ports) * thickness * unit) / 2
      for (const p of ports) {
        const lane = lanes[p.index]
        lane.width = p.weight * thickness * unit
        lane[p.start ? 'from' : 'to'] = cursor + lane.width / 2
        cursor += lane.width
      }
    }
  }
  const groups = new Map<string, number[]>()
  lanes.forEach((lane, i) => {
    const a = positions.get(links[i].from)!,
      b = positions.get(links[i].to)!
    const bend = lane.loop
      ? (a.level === end ? -1 : 1) *
        Math.min(gap * unit * 0.45, Math.abs(lane.to - lane.from) * 0.5 + 10 * unit)
      : (b.x - a.x) * 0.48
    lane.d = `M${a.x},${lane.from}C${a.x + bend} ${lane.from} ${b.x + (lane.loop ? bend : -bend)} ${lane.to} ${b.x},${lane.to}`
    const key = focus.relations.get(a.level === 1 ? a.id : b.id)
    if (key && lane.direct && !lane.loop) {
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push((lane.from + lane.to) / 2)
    }
  })
  const relations = Array.from(groups, ([label, ys]) => ({
    label,
    y: ys.reduce((a, b) => a + b, 0) / ys.length,
    x: (x(0) + x(1)) / 2,
  })).sort((a, b) => a.y - b.y)
  let previous = -Infinity
  const captions = relations.filter((r) => {
    if (compact || r.y - previous < 15 * unit || r.label.length * 6 > gap - 16) return false
    previous = r.y
    return true
  })
  return { positions, lanes, headers, captions, compact, gap, unit, separate, columns }
}
