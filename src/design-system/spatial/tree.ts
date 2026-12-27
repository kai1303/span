import { hierarchy, treemap } from 'd3-hierarchy'
import { box, fmt, tone, type Item, type Plot } from './model.ts'

export type Allocation = {
  id: string
  label: string
  value: number
  color?: string
  detail?: string
  open?: Item['open']
}
export function tree(data: Allocation[], unit = ''): Plot {
  const rows = data.filter((r) => Number.isFinite(r.value) && r.value > 0)
  const sum = rows.reduce((s, r) => s + r.value, 0)
  const summary = fmt(sum) + unit + ' total'
  if (!sum) return { kind: 'treemap', summary, items: [], keys: [] }
  const root = hierarchy<{ row?: Allocation; children?: { row: Allocation }[] }>({
    children: rows.map((row) => ({ row })),
  })
    .sum((d) => d.row?.value ?? 0)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
  const cells = treemap<typeof root.data>().size([10, 6])(root).leaves()
  const items: Item[] = cells.map(({ x0, x1, y0, y1, data }, i) => {
    const r = data.row!
    // Area encodes the allocation. Give every tile the same shallow edge.
    const h = 0.42
    const share = fmt((r.value / sum) * 100) + '%'
    const x = (x0 + x1) / 2,
      z = (y0 + y1) / 2
    return {
      id: r.id,
      label: r.label,
      color: r.color ?? tone(i),
      value: fmt(r.value) + unit,
      open: r.open,
      share,
      note: share + ' of ' + fmt(sum) + unit,
      rows: r.detail ? [r.detail] : undefined,
      anchor: [x, h, z],
      faces: box(x0, y0, x1 - x0, y1 - y0, 0, h),
    }
  })
  return {
    kind: 'treemap',
    summary,
    items,
    keys: items.map(({ id, color, label, value }) => ({ id, color, label, value })),
  }
}
