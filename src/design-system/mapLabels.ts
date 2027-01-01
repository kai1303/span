import { directNeighbors, type MapLink, type MapNode, type networkLayout } from './radialLayout.ts'

// Split long names at a word boundary near the middle. Keep both halves visible.
export function labelLines(name: string, limit: number) {
  if (name.length <= limit) return [name]
  const middle = Math.floor(name.length / 2)
  const breaks = [...name.matchAll(/\s/g)].map((m) => m.index)
  const split = breaks.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0] ?? middle
  return [name.slice(0, split).trim(), name.slice(split).trim()]
}

// A truncated Sankey label must still read from its beginning. Prefer word
// or camel-case boundaries before splitting a long identifier.
export function flowLines(name: string, chars: number) {
  if (name.length <= chars) return [name]
  const breaks = [...name.matchAll(/\s|(?<=[a-z])(?=[A-Z])/g)]
    .map((m) => m.index)
    .filter((i) => i <= chars && i > 0)
  const middle = Math.min(chars, Math.round(name.length / 2))
  const split = breaks.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0] ?? chars
  return [name.slice(0, split).trim(), name.slice(split).trim()]
}

// The graph window holds at most 180 records. Give each one a footprint large
// enough for its icon and two lines of text, even if a new link changes its degree.
const columns = 13,
  rows = 14
const slotWidth = 92,
  slotHeight = 54
export const networkWidth = columns * slotWidth + 16

type Placement = { slot: number; x: number; y: number; angle: number; lines: string[] }

export function placeNetwork(
  nodes: MapNode[],
  links: MapLink[],
  anchors: ReturnType<typeof networkLayout>,
  previous?: Map<string, Placement>,
) {
  const positions = new Map<string, Placement>()
  const available = new Set(Array.from({ length: columns * rows }, (_, i) => i))
  const retained = nodes.filter((n) => previous?.has(n.id))
  const reuse = previous && retained.length >= Math.max(nodes.length, previous.size) * 0.8
  if (reuse) for (const n of retained) available.delete(previous.get(n.id)!.slot)
  const cx = (slot: number) => ((slot % columns) - (columns - 1) / 2) * slotWidth
  const cy = (slot: number) => (Math.floor(slot / columns) - (rows - 1) / 2) * slotHeight
  for (const { id, label } of nodes) {
    const lines = directNeighbors(id, links).size > 1 ? labelLines(label, 16) : []
    const old = reuse && previous.get(id)
    if (old) {
      positions.set(id, { ...old, lines })
      continue
    }
    const anchor = anchors.get(id)!
    const x = anchor.x * 1.48,
      y = anchor.y * 0.92
    let slot = 0,
      distance = Infinity
    for (const candidate of available) {
      const d = (cx(candidate) - x) ** 2 + (cy(candidate) - y) ** 2
      if (d < distance) {
        slot = candidate
        distance = d
      }
    }
    available.delete(slot)
    positions.set(id, { slot, x: cx(slot), y: cy(slot) - 11, angle: 0, lines })
  }
  return positions
}

// Keep names horizontal outside the rim. Pack each side in angular order and
// displace only the labels when adjacent nodes share a small arc.
export function ringLabels(
  positions: ReadonlyMap<string, { x: number; y: number }>,
  labels: ReadonlyMap<string, string>,
  width: number,
  unit: number,
) {
  const font = Math.min(17, Math.max(14, 12 * unit))
  const step = font * 1.16
  const half = (width * unit) / 2
  const points = [...labels].flatMap(([id, name]) => {
    const p = positions.get(id)
    if (!p) return []
    const space = half - Math.abs(p.x) * 1.14 - 14
    const lines = labelLines(name, Math.min(24, Math.floor(space / (font * 0.56))))
    return [{ id, name, p, lines, height: lines.length * step, y: p.y * 1.16 }]
  })
  return [-1, 1].flatMap((side) => {
    const gap = 12
    // On dense traces keep labels in priority order until the margin is full.
    let remaining = 732 + gap
    const rows = points
      .filter(({ p, height }) => {
        if ((p.x < 0 ? -1 : 1) !== side || height + gap > remaining) return false
        remaining -= height + gap
        return true
      })
      .sort((a, b) => a.p.y - b.p.y)
    let edge = -366
    for (const row of rows) {
      row.y = Math.max(row.y, edge + row.height / 2)
      edge = row.y + row.height / 2 + gap
    }
    // Average the two packing directions so a cluster stays close to its dots.
    edge = 366
    for (const row of rows.slice().reverse()) {
      const up = Math.min(row.p.y * 1.16, edge - row.height / 2)
      row.y = (row.y + up) / 2
      edge = up - row.height / 2 - gap
    }
    // Reserve space for the remaining rows at the top and bottom of the ring.
    edge = -366
    return rows.map(({ id, name, p, lines, height, y }) => {
      const min = edge + height / 2
      y = Math.max(min, Math.min(y, min + remaining))
      remaining -= y - min
      edge = y + height / 2 + gap
      const near = Math.max(0, Math.abs(y) - height / 2)
      const x = side * Math.max(Math.abs(p.x) * 1.12, Math.sqrt(Math.max(0, 313 ** 2 - near ** 2)))
      // Allow a small squeeze before truncating names at the edge of the canvas.
      const available = half - Math.abs(x) - 8
      // Near the horizontal axis, a long identifier may need a smaller
      // font to stay intact. Keep the original packing and leader line.
      const longest = Math.max(1, ...lines.map((line) => line.length))
      const fitted = Math.max(12, Math.min(font, available / (longest * 0.48)))
      const limit = Math.max(2, Math.floor(available / (fitted * 0.47)))
      const leader = `M${p.x * 1.04},${p.y * 1.04}L${x - side * 6},${y}`
      return {
        id,
        name,
        side,
        x,
        y,
        font: fitted,
        step,
        height,
        available,
        leader,
        lines: lines.map((line) => (line.length > limit ? line.slice(0, limit - 1).trimEnd() + '…' : line)),
      }
    })
  })
}
