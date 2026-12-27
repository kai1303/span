export type Vec = [number, number, number]
export type Face = { points: Vec[]; tone: number }
export type Item = {
  id: string
  label: string
  value: string
  color: string
  faces: Face[]
  anchor: Vec
  group?: string
  note?: string
  tag?: string
  share?: string
  readings?: { point: Vec; time: number; date: string; value: string }[]
  rows?: string[]
  explode?: Vec
  open?: (trigger: HTMLButtonElement) => void
  action?: string
}
export type Link = { from: string; to: string }
export type Key = {
  label: string
  color: string
  id: string
  value?: string
  active?: boolean
  select?: () => void
}
export type Plot = {
  kind: 'bars' | 'ring' | 'area' | 'network' | 'treemap'
  summary: string
  items: Item[]
  keys: Key[]
  links?: Link[]
  marks?: { point: Vec; label: string; total?: boolean }[]
  lines?: { points: Vec[]; color?: string; dashed?: boolean; label?: string }[]
}
const palette = ['var(--accent-icon)', 'var(--positive)', 'var(--warning)', '#77b4eb', '#d996c8', '#f29388']
export const tone = (i: number) => palette[i % palette.length]
export const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
export function loft(base: Vec[], top: Vec[]): Face[] {
  const walls = base.map((a, i) => {
    const j = (i + 1) % base.length
    return {
      points: [a, base[j], top[j], top[i]],
      tone: 0.55 + 0.18 * Math.abs(Math.cos(Math.atan2(base[j][2] - a[2], base[j][0] - a[0]) + 0.25)),
    }
  })
  return [...walls, { points: top, tone: 1 }]
}
export function box(x: number, z: number, w: number, d: number, y: number, h: number) {
  const rect = (a: number): Vec[] => [
    [x, a, z],
    [x + w, a, z],
    [x + w, a, z + d],
    [x, a, z + d],
  ]
  return loft(rect(y), rect(y + h))
}
export function inspectItems(plot: Plot, selected: Item) {
  const ids = new Set([selected.id])
  if (plot.kind === 'network')
    for (const { from, to } of plot.links ?? []) {
      if (from === selected.id || to === selected.id) {
        ids.add(from)
        ids.add(to)
      }
    }
  return plot.items.filter((item) => ids.has(item.id) || (selected.group && selected.group === item.group))
}
