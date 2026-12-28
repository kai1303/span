import { directNeighbors, type MapLink, type MapNode, type networkLayout } from './radialLayout.ts'

// Split long names at a word boundary near the middle. Keep both halves visible.
export function labelLines(name: string, limit: number) {
  if (name.length <= limit) return [name]
  const middle = Math.floor(name.length / 2)
  const breaks = [...name.matchAll(/\s/g)].map((m) => m.index)
  const split = breaks.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0] ?? middle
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
