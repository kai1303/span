import { areaScale } from './areaScale.ts'
import { tone, fmt, type Plot, type Item, type Vec } from './model.ts'
export type Series = {
  id: string
  label: string
  color?: string
  points: readonly { x: number; y: number | null }[]
}
export type AreaInput = {
  series: readonly Series[]
  formatX?: (x: number) => string
  formatValue?: (n: number) => string
  goal?: number
  bounds?: [number, number]
}
export function area({ series, formatX = fmt, formatValue = fmt, goal, bounds }: AreaInput): Plot {
  const clean = series.map((s) => ({
    ...s,
    points: s.points
      .filter((p) => Number.isFinite(p.x))
      .slice()
      .sort((a, b) => a.x - b.x),
  }))
  const all = clean.flatMap((s) => s.points).filter((p) => p.y != null && Number.isFinite(p.y))
  if (!all.length) return { kind: 'area', items: [], keys: [], summary: 'No readings' }
  const ticks = [...new Set(all.map((p) => p.x))].sort((a, b) => a - b)
  const min = ticks[0],
    max = ticks.at(-1)!
  const x = (v: number) => (max === min ? 5 : (10 * (v - min)) / (max - min))
  const { y, base, lines } = areaScale(
    all.map((p) => p.y!),
    formatValue,
    bounds,
    goal,
  )
  const items: Item[] = []
  for (const [i, s] of clean.entries()) {
    const valid = s.points.filter((p) => p.y != null && Number.isFinite(p.y))
    const last = valid.at(-1)
    if (!last) continue
    const z = (clean.length - i - 1) * -Math.min(1.55, 4 / clean.length)
    const faces: Item['faces'] = []
    let segment: Vec[] = []
    function flush() {
      if (!segment.length) return
      if (segment.length === 1) {
        const [a, b] = segment[0]
        segment = [
          [a - 0.08, b, z],
          [a + 0.08, b, z],
        ]
      }
      const start = segment[0],
        end = segment.at(-1)!
      const front: Vec[] = [[start[0], base, z], ...segment, [end[0], base, z]]
      const back = front.map(([u, v]): Vec => [u, v, z - 0.24])
      faces.push(
        { points: back, tone: 0.62 },
        { points: front, tone: 0.85 },
        { points: [...segment, ...back.slice(1, -1).reverse()], tone: 1 },
      )
      for (const j of [0, front.length - 2])
        faces.push({ points: [front[j], front[j + 1], back[j + 1], back[j]], tone: 0.56 })
      segment = []
    }
    for (const p of s.points) {
      if (p.y == null || !Number.isFinite(p.y)) flush()
      else segment.push([x(p.x), y(p.y), z])
    }
    flush()
    const readings = valid.map((p) => ({
      point: [x(p.x), y(p.y!), z] as Vec,
      time: p.x,
      date: formatX(p.x),
      value: formatValue(p.y!),
    }))
    items.push({
      id: s.id,
      label: s.label,
      color: s.color ?? tone(i),
      value: formatValue(last.y!),
      note: 'Latest · ' + formatX(last.x),
      readings,
      rows: readings
        .slice()
        .reverse()
        .map((p) => p.date + ' · ' + p.value),
      faces,
      anchor: [x(last.x), y(last.y!), z],
    })
  }
  const count = Math.min(4, ticks.length)
  const marks = Array.from({ length: count }, (_, i) => {
    const v = ticks[Math.round((i * (ticks.length - 1)) / Math.max(1, count - 1))]
    return { point: [x(v), 0, 0] as Vec, label: formatX(v) }
  })
  return {
    kind: 'area',
    items,
    summary: goal != null ? 'Target ' + formatValue(goal) : all.length + ' readings',
    marks,
    lines,
    keys: items.map(({ id, label, color, value }) => ({ id, label, color, value })),
  }
}
