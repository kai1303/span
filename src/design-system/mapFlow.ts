import type { MapLink, MapNode } from './radialLayout.ts'

export type FlowFocus = {
  ids: string[]
  title: string
  relations: Map<string, string>
  reciprocal?: ReadonlyMap<string, readonly [string, string]>
  stages?: readonly string[]
  stageById?: ReadonlyMap<string, number>
  /** The first column starts a chain with intermediate stages. */
  cascade?: boolean
}

// One bar per entity. Reciprocal peers share the outgoing column but
// their two directed links keep separate ports and captions.
export function focusFlow(
  id: string,
  nodes: MapNode[],
  links: MapLink[],
  headings?: { incoming: string; outgoing: string },
): FlowFocus | undefined {
  const center = nodes.find((n) => n.id === id)
  if (!center || !links.length) return
  const incoming = new Set<string>()
  const outgoing = new Set<string>()
  const relations = new Map<string, string>()
  const reverse = new Map<string, string>()
  const reciprocal = new Map<string, [string, string]>()
  for (const link of links) {
    if (link.from === link.to || (link.from !== id && link.to !== id)) return
    const out = link.from === id
    const peer = out ? link.to : link.from
    if (out) outgoing.add(peer)
    else incoming.add(peer)
    if (!out && link.labels && !headings) reverse.set(peer, link.labels[0])
    if (link.labels && (out || !relations.has(peer)))
      relations.set(peer, headings && !out ? link.labels[1] : link.labels[0])
  }
  for (const key of outgoing) {
    if (!incoming.delete(key)) continue
    const forward = relations.get(key)
    const back = reverse.get(key)
    if (forward && back && forward !== back) {
      reciprocal.set(key, ['→ ' + forward, '← ' + back])
      relations.set(key, '↔ Both directions')
    } else relations.set(key, '↔ ' + (forward ?? 'Both directions'))
  }
  if (nodes.length !== incoming.size + outgoing.size + 1) return
  const stages: string[] = []
  const stageById = new Map<string, number>()
  for (const [heading, group] of [
    [headings?.incoming ?? 'Incoming', incoming],
    ['Focus', new Set([id])],
    [headings?.outgoing ?? 'Outgoing', outgoing],
  ] as const) {
    if (!group.size) continue
    for (const key of group) stageById.set(key, stages.length)
    stages.push(heading)
  }
  return { ids: [id], title: center.label, relations, reciprocal, stages, stageById }
}

type Port = { index: number; other: string; weight: number; start: boolean }
type CaptionEdge = { index: number; y: number; path: string; label: string }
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
  // Process maps keep their chronological columns, including empty future stages.
  // Knowledge graphs still arrange neighbors by distance from the focus.
  const stages = focus.stages
  const selected = new Set(focus.ids)
  const directed = !!focus.stageById
  if (stages) {
    for (const node of nodes) levels.set(node.id, focus.stageById?.get(node.id) ?? stages.indexOf(node.group))
  } else visit(focus.ids, 0)
  const separate = new Set(nodes.filter((n) => !levels.has(n.id)).map((n) => n.id))
  const limit = stages ? stages.length - 1 : width < 520 ? 3 : 4
  const last = Math.min(limit, Math.max(1, ...levels.values()))
  // Disconnected components keep their own links and never get a synthetic
  // edge to the focus. Spread them out if the selected node is isolated.
  for (const id of separate) {
    if (!levels.has(id)) visit([id], adjacent.get(id)?.length ? 1 : last)
  }
  const positions = new Map<string, Block>()
  const columns: Block[][] = stages?.map(() => []) ?? []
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
    const direct =
      directed || (stages ? selected.has(from) && selected.has(to) : a.level === 0 || b.level === 0)
    const loop = a.level === b.level
    const weight = directed ? 1 : loop ? 0.54 : direct ? (stages ? 1.5 : 2.25) : 1
    const side = (n: Block, m: Block) => (n.level < m.level || (loop && n.level !== end) ? n.right : n.left)
    side(a, b).push({ index, other: to, weight, start: true })
    side(b, a).push({ index, other: from, weight, start: false })
    return { direct, loop, weight, from: 0, to: 0, width: 0, d: '' }
  })
  const weight = (ports: Port[]) => ports.reduce((sum, p) => sum + p.weight, 0)
  const compact = !directed && width < 520
  const compactTitle = compact && stages ? focus.title : undefined
  const usable = Math.max(1, height - (compactTitle ? 82 : 54))
  let thickness = directed ? Math.min(24, Math.max(14, width / 36)) : 10
  for (const col of columns) {
    if (!col?.length) continue
    for (const b of col) b.weight = Math.max(1, weight(b.left), weight(b.right))
    const space = focus.cascade
      ? Math.min(usable * 0.64, col.length * 26)
      : Math.min(usable * 0.38, col.length * (directed ? 9 : 4))
    thickness = Math.min(thickness, (usable - space) / col.reduce((sum, b) => sum + b.weight, 0))
  }
  const inset =
    focus.cascade && end > 1
      ? Math.min(195, width * (end > 2 ? 0.21 : 0.26))
      : Math.min(end === 1 ? 254 : 218, width * (end === 1 ? 0.34 : 0.3))
  const left = directed
    ? inset
    : compact
      ? 15
      : stages
        ? Math.min(200, width * 0.225)
        : Math.min(134, width * 0.155)
  const right = directed ? width - inset : compact ? width - 18 : width - Math.min(152, width * 0.146)
  const gap = (right - left) / Math.max(1, end)
  const x = (level: number) => ((end ? left + level * gap : width / 2) - width / 2) * unit
  const headers = columns.map((col, i) => {
    if (stages) return { x: x(i), label: stages[i] }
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
    if (!col?.length) continue
    const rank = (b: Block) => {
      const parents = b.left.filter((p) => positions.get(p.other)!.level < level)
      return parents.length
        ? parents.reduce((sum, p) => sum + positions.get(p.other)!.y, 0) / parents.length
        : Infinity
    }
    col.sort(
      (a, b) =>
        Number(separate.has(a.id)) - Number(separate.has(b.id)) ||
        (level === 1 && selected.size && !focus.cascade ? group(a) - group(b) : 0) ||
        rank(a) - rank(b),
    )
    const spacing = Math.min(
      80,
      (usable - col.reduce((sum, b) => sum + b.weight * thickness, 0)) / col.length,
    )
    const total = col.reduce((sum, b) => sum + b.weight * thickness + spacing, 0)
    let cursor = (compactTitle ? 26 : focus.cascade ? 20 : 12) - total / 2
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
      if (compact && (stages || level !== 1)) continue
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
  const groups = new Map<string, CaptionEdge[]>()
  const hoverCaptions = new Map<string, CaptionEdge[]>()
  const edges = new Map<number, CaptionEdge & { x: number; short: boolean; bend: number }>()
  lanes.forEach((lane, i) => {
    const a = positions.get(links[i].from)!,
      b = positions.get(links[i].to)!
    const bend = lane.loop
      ? (a.level === end ? -1 : 1) *
        Math.min(gap * unit * 0.45, Math.abs(lane.to - lane.from) * 0.5 + 10 * unit)
      : (b.x - a.x) * 0.48
    const start = `${a.x},${lane.from}`
    const endPoint = `${b.x},${lane.to}`
    const c1 = `${a.x + bend} ${lane.from}`
    const c2 = `${b.x + (lane.loop ? bend : -bend)} ${lane.to}`
    lane.d = `M${start}C${c1} ${c2} ${endPoint}`
    // Read across the chart, including when the relationship points back toward the focus.
    const forward = lane.loop ? lane.from < lane.to : a.x < b.x
    const key =
      !directed && lane.direct && !lane.loop ? focus.relations.get(a.level === 1 ? a.id : b.id) : undefined
    const label = key ?? links[i].labels?.[forward ? 0 : 1]
    if (!label) return
    const path = forward ? lane.d : `M${endPoint}C${c2} ${c1} ${start}`
    const edge = { index: i, y: (lane.from + lane.to) / 2, path, label }
    // Resolve the specific link even when parallel links share one group caption.
    const verb = links[i].labels?.[forward ? 0 : 1] ?? label
    edges.set(i, {
      ...edge,
      label: verb,
      x: lane.loop ? a.x + 0.75 * bend : (a.x + b.x) / 2,
      short: Math.hypot(b.x - a.x, lane.to - lane.from) < (verb.length * 6.5 + 14) * unit,
      bend,
    })
    if (key) {
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(edge)
    } else if (!directed) {
      for (const id of [a.id, b.id]) {
        if (!hoverCaptions.has(id)) hoverCaptions.set(id, [])
        hoverCaptions.get(id)!.push(edge)
      }
    }
  })
  // Compare distances to the curves instead of relying on SVG paint order in dense bundles.
  function edgeAt(px: number, py: number, radius: number) {
    let closest
    let best = Infinity
    for (const edge of edges.values()) {
      const lane = lanes[edge.index]
      const margin = Math.min(best, Math.max(radius, lane.width / 2))
      if (py < Math.min(lane.from, lane.to) - margin || py > Math.max(lane.from, lane.to) + margin) continue
      const { from, to } = links[edge.index]
      const x0 = positions.get(from)!.x
      const x1 = positions.get(to)!.x
      if (px < Math.min(x0, x1, edge.x) - margin || px > Math.max(x0, x1, edge.x) + margin) continue
      let x = x0,
        y = lane.from
      for (let i = 1; i <= 32; i++) {
        const t = i / 32
        const s = t * t * (3 - 2 * t)
        const dx = x0 + (x1 - x0) * s + 3 * edge.bend * t * (1 - t) * (lane.loop ? 1 : 1 - 2 * t) - x
        const dy = lane.from + (lane.to - lane.from) * s - y
        const u = Math.max(0, Math.min(1, ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy)))
        const distance = Math.hypot(px - x - u * dx, py - y - u * dy)
        if (distance <= margin && distance < best) {
          best = distance
          closest = edge.index
        }
        x += dx
        y += dy
      }
    }
    return closest
  }
  const relations = Array.from(groups, ([label, edges]) => ({
    label,
    edges,
    y: edges.reduce((sum, edge) => sum + edge.y, 0) / edges.length,
    x: (x(0) + x(1)) / 2,
  })).sort((a, b) => a.y - b.y)
  let previous = -Infinity
  const captions = relations.filter((r) => {
    if (compact || r.y - previous < 15 * unit || r.label.length * 6 > gap - 16) return false
    previous = r.y
    return true
  })
  const headerY = (-height / 2 + 20) * unit
  return {
    directed,
    positions,
    lanes,
    headers,
    headerY,
    compactTitle,
    captions,
    hoverCaptions,
    edges,
    edgeAt,
    width: width * unit,
    height: height * unit,
    compact,
    gap,
    left,
    unit,
    separate,
    columns,
  }
}
