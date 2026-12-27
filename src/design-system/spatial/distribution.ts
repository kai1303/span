import type { BarData } from '../home/BarParts'
import type { Slice } from '../home/chartTheme'
import { box, loft, tone, fmt, type Vec, type Plot, type Item } from './model.ts'

export type BarInput = BarData & { unit?: string; onSelect?: (index: number, key: string) => void }
export function bars({ data, series, unit = '', onSelect }: BarInput): Plot {
  const items: Item[] = []
  const read = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0)
  const sums = data.map((r) => series.reduce((s, k) => s + read(r.values[k.key]), 0))
  const max = Math.max(...sums, 0)
  const span = Math.min(21, Math.max(10, data.length * 0.68))
  const step = span / Math.max(1, data.length)
  const width = Math.min(1.34, step * 0.54)
  const depth = Math.min(0.43, step * 0.32)
  const marks: Plot['marks'] = []
  const totals = series.map(() => 0)
  data.forEach(({ values, label }, i) => {
    const x = step * (i + 0.5)
    let y = 0
    marks.push({ point: [x, 0, 0], label })
    series.forEach((s, j) => {
      const n = read(values[s.key])
      if (!n) return
      const h = (n / max) * 3.7
      totals[j] += n
      items.push({
        id: JSON.stringify([i, label, s.key]),
        group: String(i),
        label: s.label,
        value: fmt(n) + unit,
        color: s.color ?? tone(j),
        note: label + ' · ' + fmt(sums[i]) + unit + ' total',
        faces: box(x - width / 2, -depth / 2, width, depth, y, h),
        anchor: [x, y + h, 0],
        explode: [0, j * 0.36, 0],
        open: onSelect ? () => onSelect(i, s.key) : undefined,
      })
      y += h
    })
    if (y > 0) marks.push({ point: [x, y, 0], label: fmt(sums[i]) + unit, total: true })
  })
  const keys = series.map((s, i) => ({
    label: s.label,
    color: s.color ?? tone(i),
    value: fmt(totals[i]) + unit,
    id: items.find((it) => it.label === s.label)?.id ?? '',
  }))
  return {
    kind: 'bars',
    summary: fmt(sums.reduce((a, b) => a + b, 0)) + unit + ' total',
    items,
    marks,
    keys,
    lines: [0, 0.5, 1].map((v) => ({
      points: [
        [0, 3.7 * v, depth / 2],
        [span, 3.7 * v, depth / 2],
      ],
      dashed: v > 0,
    })),
  }
}

export type RingInput = {
  data: Slice[]
  unit?: string
  selected?: string
  onSelect?: (label: string) => void
}
export function ring({ data, unit = '', onSelect, selected }: RingInput): Plot {
  const slices = data.filter((d) => Number.isFinite(d.value) && d.value > 0)
  const total = slices.reduce((sum, d) => sum + d.value, 0)
  let angle = -Math.PI / 2
  const items: Item[] = slices.map(({ label, value, color }, i) => {
    const arc = (value / total) * 2 * Math.PI
    const gap = slices.length === 1 ? 0 : Math.min(0.035, arc * 0.1)
    const start = angle + gap / 2,
      mid = angle + arc / 2
    angle += arc
    const steps = Math.max(3, Math.ceil(arc * 18))
    const path = (r: number, y: number) =>
      Array.from({ length: steps + 1 }, (_, j): Vec => {
        const t = start + ((arc - gap) * j) / steps
        return [Math.cos(t) * r, y, Math.sin(t) * r]
      })
    const layer = (y: number) => [...path(3, y), ...path(1.84, y).reverse()]
    const position = (r: number): Vec => [r * Math.cos(mid), 0.72, r * Math.sin(mid)]
    return {
      id: JSON.stringify([label, i]),
      label,
      value: fmt(value) + unit,
      color: color ?? tone(i),
      note: fmt((value / total) * 100) + '% of ' + fmt(total) + unit,
      faces: loft(layer(0), layer(0.72)),
      anchor: position(2.42),
      explode: position(0.65),
      open: onSelect ? () => onSelect(label) : undefined,
      action: selected === label ? 'Clear selection' : 'Select',
    }
  })
  return {
    kind: 'ring',
    items,
    summary: fmt(total) + unit + ' total',
    keys: items.map((i) => ({
      label: i.label,
      value: i.value,
      id: i.id,
      color: i.color,
      active: selected === i.label,
      select: onSelect ? () => onSelect(i.label) : undefined,
    })),
  }
}
