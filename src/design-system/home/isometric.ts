import { moveDay, parseDay } from '../dates.ts'
import { inRange } from '../periods.ts'

export type HeatPoint = { date: string; value: number }
export type Projection = '3D' | '2D'

// The first axis advances a week. The second moves down the days of that week.
export function heatGrid(data: HeatPoint[], from: string, to: string, projection: Projection) {
  if (!inRange(from) || !inRange(to, from)) return
  const offset = (parseDay(from).getDay() + 6) % 7
  const length = 1 + (Date.parse(to) - Date.parse(from)) / 86400000
  if (length > 366) return
  const weeks = Math.ceil((length + offset) / 7)
  const values = new Map<string, number>()
  for (const { date, value } of data) {
    if (date >= from && date <= to && Number.isFinite(value) && value >= 0)
      values.set(date, (values.get(date) ?? 0) + value)
  }
  const peak = Math.max(1, ...values.values())
  const depth = projection === '3D'
  const pos = (week: number, day: number) => ({ x: week, y: day })
  const days = Array.from({ length }, (_, index) => {
    const date = moveDay(from, index)
    const col = Math.floor((index + offset) / 7),
      row = (index + offset) % 7
    const value = values.get(date) ?? 0
    const level = Math.ceil((4 * value) / peak)
    const height = depth ? 3 + (value / peak) * 50 : 0
    return { date, index, value, level, height, ...pos(col, row) }
  })
  return { days, weeks, depth, pos }
}
export type Grid = NonNullable<ReturnType<typeof heatGrid>>
export type Day = Grid['days'][number]
export type Faces = { dx: number; dy: number; sx: number; sy: number }
export function tilePaths(grid: Grid | Faces, h: number) {
  const { dx, dy, sx, sy } =
    'dx' in grid ? grid : grid.depth ? { dx: 36, dy: 8, sx: -16, sy: 15 } : { dx: 32, dy: 0, sx: 0, sy: 27 }
  const x = dx * 0.9,
    y = dy * 0.9,
    u = sx * 0.9,
    v = sy * 0.9
  const front = x + u,
    bottom = y + v
  return {
    top: `M0 ${-h} L${x} ${y - h} L${front} ${bottom - h} L${u} ${v - h} Z`,
    left: `M${u} ${v} L${front} ${bottom} v${-h} L${u} ${v - h} Z`,
    right: `M${x} ${y} L${front} ${bottom} v${-h} L${x} ${y - h} Z`,
  }
}

export function nextIndex(key: string, index: number, length: number) {
  const delta: Record<string, number> = {
    ArrowLeft: -7,
    ArrowRight: 7,
    ArrowUp: -1,
    ArrowDown: 1,
    Home: -index,
    End: length,
  }
  if (Object.hasOwn(delta, key)) return Math.min(length - 1, Math.max(0, index + delta[key]))
}
