type Point = { x: number; y: number }

// Find a centered, horizontal label box inside a projected parallelogram.
// Each pair of parallel edges constrains the available width at a given height.
export function tileLabel([a, b, , d]: Point[]) {
  const ux = Math.abs(b.x - a.x),
    uy = Math.abs(b.y - a.y)
  const vx = Math.abs(d.x - a.x),
    vy = Math.abs(d.y - a.y)
  const area = Math.abs((b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x))
  for (const height of [56, 36, 18]) {
    const room = (dx: number, dy: number) => {
      const space = area - (height + 6) * dx
      return space <= 0 ? 0 : dy === 0 ? Infinity : space / dy
    }
    const width = Math.floor(Math.min(room(ux, uy), room(vx, vy))) - 6
    if (width >= (height === 18 ? 20 : 42)) return { width, height }
  }
  return { width: 0, height: 0 }
}
