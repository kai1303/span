import type { Reading } from './model.ts'

const keyMetrics = ['Cycle time', 'Deployment frequency', 'Change failure rate', 'Recovery time']
export function highlights(rows: Reading[]) {
  const ranked = keyMetrics.map((name) => rows.find((r) => r.item.title.toLowerCase() === name.toLowerCase()))
  const first = ranked.filter((r): r is Reading => !!r)
  return [...first, ...rows.filter((r) => !first.includes(r))].slice(0, 4)
}

export function chartGroups(rows: Reading[]) {
  const delivery = rows.filter((r) => r.group === 'Delivery')
  const quality = rows.filter((r) => r.group === 'Quality' || r.group === 'Reliability')
  const others = rows.filter((r) => r.group === 'Business' || r.group === 'Ungrouped')
  // Reserve two chart slots. All matching metrics stay available in the library.
  return [
    { label: 'Delivery performance', rows: delivery, bars: false },
    { label: 'Quality & reliability', rows: quality, bars: true },
    { label: 'Other metrics', rows: others, bars: false },
  ]
    .filter((g) => g.rows.length)
    .slice(0, 2)
}

export function byUnit(rows: Reading[]) {
  const groups = new Map<string, Reading[]>()
  for (const r of rows) {
    if (!groups.has(r.unit)) groups.set(r.unit, [])
    groups.get(r.unit)!.push(r)
  }
  return [...groups].sort((a, b) => b[1].length - a[1].length)
}
