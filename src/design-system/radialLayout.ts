export type MapPoint = { x: number; y: number }
export type MapNode = { id: string; label: string; group: string; branch: string }
export type MapLink = { from: string; to: string }
type Position = MapPoint & { angle: number }
const turn = Math.PI * 2
const polar = (angle: number, r: number): Position => ({
  x: Math.cos(angle) * r,
  y: Math.sin(angle) * r,
  angle,
})
const point = ({ x, y }: MapPoint) => x + ',' + y

const radius = 278

// Use a partial path so each segment has its own tight interaction bounds.
function arc(angle: number, sweep: number, r: number, gap = 4) {
  const half = sweep / 2 - Math.min(sweep / 8, gap / (2 * r))
  const from = point(polar(angle - half, r))
  const to = point(polar(angle + half, r))
  return `M${from}A${r} ${r} 0 ${half * 2 > Math.PI ? 1 : 0} 1 ${to}`
}

function chordPull(a: MapPoint, b: MapPoint) {
  // Nearby endpoints need a shallower bend so their links stay near the rim.
  return Math.max(0.32, 0.85 - Math.hypot(b.x - a.x, b.y - a.y) / (radius * 2))
}

export function chord(a: MapPoint, b: MapPoint) {
  const pull = chordPull(a, b)
  return `M${point(a)}C${a.x * pull} ${a.y * pull} ${b.x * pull} ${b.y * pull} ${point(b)}`
}

function freeControl(a: MapPoint, b: MapPoint) {
  return { x: (a.x + b.x) * 0.42, y: (a.y + b.y) * 0.42 }
}

export function freeCurve(a: MapPoint, b: MapPoint) {
  return `M${point(a)}Q${point(freeControl(a, b))} ${point(b)}`
}

function groupBy(nodes: MapNode[], key: (node: MapNode) => string) {
  const groups = new Map<string, MapNode[]>()
  for (const n of nodes) {
    const label = key(n)
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label)!.push(n)
  }
  return groups
}

// Include the entire arc, the outer labels and the space where the chords meet.
function sectorBounds(start: number, end: number, limbs: { joint: Position }[], inner = 0) {
  const points = [polar(start, 296), polar(end, 296), polar(start, inner), polar(end, inner)]
  const quarter = turn / 4
  for (let angle = Math.ceil(start / quarter) * quarter; angle < end; angle += quarter) {
    points.push(polar(angle, 296))
  }
  for (const { joint } of limbs) points.push(polar(joint.angle, 372))
  return bounds(points, 20)
}

function bounds(points: MapPoint[], padding: number) {
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const left = Math.min(...xs),
    right = Math.max(...xs)
  const top = Math.min(...ys),
    bottom = Math.max(...ys)
  return {
    x: (left + right) / 2,
    y: (top + bottom) / 2,
    width: right - left + 2 * padding,
    height: bottom - top + 2 * padding,
  }
}

export function radialLayout(nodes: MapNode[]) {
  const groups = Array.from(
    groupBy(nodes, (n) => n.group),
    ([name, items]) => {
      const branches = Array.from(
        groupBy(items, (n) => n.branch),
        ([label, rows]) => ({ label, rows, weight: Math.max(3, rows.length) + 0.4 }),
      )
      const weight = branches.reduce((sum, b) => sum + b.weight, 0)
      return { name, branches, weight, count: items.length, span: Math.max(16, weight) + 2 }
    },
  )
  const step =
    turn /
    Math.max(
      1,
      groups.reduce((sum, g) => sum + g.span, 0),
    )
  let start = -Math.PI / 2
  const positions = new Map<string, Position>()
  const slots = new Map<string, number>()
  const hubs = groups.map(({ name, branches, weight, span, count }) => {
    const hub = polar(start + (span * step) / 2, 100)
    const first = start + step
    let cursor = first
    start += span * step
    const limbs = branches.map(({ label, rows, weight: w }) => {
      const sweep = ((span - 2) * step * w) / weight
      const joint = polar(cursor + sweep / 2, 301)
      rows.forEach((node, i) => {
        const pitch = sweep / rows.length
        const angle = cursor + pitch * (i + 0.5)
        // Each hit target fits its angular slot even at its inner edge.
        slots.set(node.id, Math.min(36, pitch * (radius - 18)))
        positions.set(node.id, polar(angle, radius))
      })
      const end = cursor + sweep
      const focus = sectorBounds(cursor, end, [{ joint }], 135)
      const hit = arc(joint.angle, sweep, 300, 0)
      cursor = end
      return { label, joint, rows, segment: arc(joint.angle, sweep, 292), hit, focus }
    })
    return {
      name,
      count,
      hub,
      focus: sectorBounds(first, cursor, limbs),
      title: polar(hub.angle, 246),
      band: arc(hub.angle, (span - 2) * step, 263),
      limbs,
    }
  })
  return { hubs, positions, slots, spacing: Math.max(7, Math.min(16, radius * step)) }
}

// Preserve the user's spatial context for small updates, including replacements at the window limit.
// Search and large filter changes get a fresh layout so they can use the whole canvas.
function updateNetwork(
  nodes: MapNode[],
  links: MapLink[],
  ring: ReturnType<typeof radialLayout>,
  previous: Map<string, Position>,
) {
  const points = new Map<string, Position>()
  const added: MapNode[] = []
  for (const node of nodes) {
    const p = previous.get(node.id)
    if (p) points.set(node.id, p)
    else added.push(node)
  }
  if (!points.size || points.size < Math.max(nodes.length, previous.size) * 0.8) return
  if (!added.length && points.size === previous.size) return previous
  for (const node of added) {
    const linked = [...directNeighbors(node.id, links)]
      .map((id) => points.get(id))
      .filter((p) => p !== undefined)
    const anchor = linked.length
      ? {
          x: linked.reduce((sum, p) => sum + p.x, 0) / linked.length,
          y: linked.reduce((sum, p) => sum + p.y, 0) / linked.length,
        }
      : ring.positions.get(node.id)!
    // Search outwards from the neighbors, leaving room for a 23-unit icon.
    let chosen: Position | undefined
    let clearance = -1
    for (let i = 0; i < 512; i++) {
      const offset = polar(i * 2.39996, 16 * Math.sqrt(i))
      const x = anchor.x + offset.x,
        y = anchor.y + offset.y
      if (Math.abs(x) > 365 || Math.abs(y) > 360) continue
      let distance = Infinity
      for (const p of points.values()) {
        distance = Math.min(distance, (p.x - x) ** 2 + (p.y - y) ** 2)
        if (distance <= clearance) break
      }
      if (distance > clearance) {
        chosen = { x, y, angle: 0 }
        clearance = distance
        if (distance >= 36 ** 2) break
      }
    }
    if (!chosen || clearance < 28 ** 2) return
    points.set(node.id, chosen)
  }
  return points
}

// Relax a stable spiral seed toward linked neighbours. No simulation runs while idle.
export function networkLayout(
  nodes: MapNode[],
  links: MapLink[],
  ring: ReturnType<typeof radialLayout>,
  previous?: Map<string, Position>,
) {
  if (previous) {
    const updated = updateNetwork(nodes, links, ring, previous)
    if (updated) return updated
  }
  const points = new Map<string, Position>()
  for (const { hub, limbs } of ring.hubs) {
    limbs
      .flatMap((b) => b.rows)
      .forEach(({ id }, i) => {
        const p = polar(i * 2.39996, 23 * Math.sqrt(i))
        points.set(id, { x: hub.x * 2.65 + p.x, y: hub.y * 2.65 + p.y, angle: 0 })
      })
  }
  const list = nodes.map((n) => points.get(n.id)!)
  function pull(a: MapPoint, b: MapPoint, amount: number) {
    const dx = (b.x - a.x) * amount,
      dy = (b.y - a.y) * amount
    a.x += dx
    a.y += dy
    b.x -= dx
    b.y -= dy
  }
  const pairs = links.flatMap(({ from, to }) => {
    const a = points.get(from),
      b = points.get(to)
    return a && b ? [{ a, b }] : []
  })
  for (let pass = 0; pass < 65; pass++) {
    const strength = 0.023 * (1 - pass / 65)
    for (const { a, b } of pairs) pull(a, b, strength)
    for (let i = 0; i < list.length; i++) {
      const a = list[i]
      for (let j = 0; j < i; j++) {
        const b = list[j],
          dx = b.x - a.x,
          dy = b.y - a.y
        const squared = dx * dx + dy * dy
        if (squared > 0 && squared < 1600) pull(a, b, 0.42 * (1 - 40 / Math.sqrt(squared)))
      }
    }
  }
  for (const axis of ['x', 'y'] as const) {
    const values = list.map((p) => p[axis])
    const center = (Math.max(...values) + Math.min(...values)) / 2
    for (const p of list) p[axis] -= center
  }
  const width = Math.max(150, ...list.map((p) => Math.abs(p.x)))
  const height = Math.max(150, ...list.map((p) => Math.abs(p.y)))
  for (const p of list) {
    p.x *= 365 / width
    p.y *= 360 / height
  }
  return points
}

export function directNeighbors(root: string, links: MapLink[]) {
  const direct = new Set<string>()
  for (const { from, to } of links) {
    if (from === root) direct.add(to)
    if (to === root) direct.add(from)
  }
  direct.delete(root)
  return direct
}
