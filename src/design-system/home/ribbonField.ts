import type { MotionValue } from 'motion/react'
import { COL, ROW, TALL, SHADES, hash, lane, type Spot } from '../laneField'

export const tileHeight = 4 * ROW

// Repeat the middle of a running lane vertically. The ribbon supplies its own edges.
// Batch slivers by shade, so each route only needs four SVG paths.
export function drawRibbonField(
  tile: SVGPatternElement,
  key: string,
  clock: MotionValue<number>,
  width: number,
) {
  // Keep the same phase when filtering changes the position of a route.
  const seed = Array.from(key).reduce((n, ch) => (31 * n + ch.charCodeAt(0)) % 997, 0) / 17
  const strokes = Array.from(tile.querySelectorAll('path'))
  const spot: Spot = { x: 0, y: 0, w: width, h: tileHeight * 2, t: 0, v: [1, 0, 0] }
  const cols = Math.floor(spot.w / COL)
  const left = (spot.w - cols * COL + COL) / 2
  const cells = Array.from({ length: cols * 4 }, (_, n) => {
    const c = n % cols
    const r = Math.floor(n / cols)
    const x = left + c * COL
    const y = r * ROW
    return { x, y, grain: 0.7 + 0.3 * hash(c, r), line: `M${x.toFixed(1)} ${y.toFixed(1)}v${TALL}` }
  })
  const paths = SHADES.map(() => '')
  function paint(time: number) {
    spot.t = time
    paths.fill('')
    for (const cell of cells) {
      spot.x = cell.x
      spot.y = cell.y + (ROW + tileHeight) / 2
      const density = lane(spot, seed, true) * cell.grain
      const shade = SHADES.findIndex(([threshold]) => density >= threshold)
      if (shade >= 0) paths[shade] += cell.line
    }
    strokes.forEach((stroke, i) => {
      if (stroke.getAttribute('d') !== paths[i]) stroke.setAttribute('d', paths[i])
    })
  }
  paint(clock.get())
  return clock.on('change', paint)
}
