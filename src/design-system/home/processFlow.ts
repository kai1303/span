export type ProcessPath = {
  id: string
  source: string
  steps: string[]
  stop?: { label: string; color: string }
}
export type ProcessStep = { label: string; color: string }
export type Segment = { key: string; label: string; ids: string[]; color: string }
type Port = Segment & { x: number; y: number; size: number; incoming: number; outgoing: number }
type Stream = Segment & { path: string; from: string }
const palette = ['#a89aff', '#70b8ec', '#62c8ab', '#f2b976', '#e497b2', '#8f9cef', '#92c7c5']
const center = 132
const stepWidth = 146
// Paths can end early or skip steps. Stack actual transitions only, with one constant unit per record.
export function processLayout(steps: ProcessStep[], rows: ProcessPath[]) {
  const unit = Math.min(22, 126 / Math.max(1, rows.length))
  const width = stepWidth * steps.length
  const x = (i: number) => stepWidth * (i + 0.5)
  const ports: Port[] = [],
    streams: Stream[] = []
  function port(key: string, label: string, color: string, ids: string[], left: number, mid: number) {
    const size = ids.length * unit
    const p = { key, label, color, ids, x: left, y: mid - size / 2, size, incoming: 0, outgoing: 0 }
    ports.push(p)
    return p
  }
  const main = steps.map((s, i) =>
    port(
      'stage:' + s.label,
      s.label,
      s.color,
      rows.filter((r) => i === 0 || r.steps.includes(s.label)).map((r) => r.id),
      x(i),
      center,
    ),
  )
  const channels = [...new Set(rows.map((r) => r.source))].sort()
  const gap = (246 - rows.length * unit) / Math.max(1, channels.length)
  let y = 9
  const sources = channels.map((name, i) => {
    const ids = rows.filter((r) => r.source === name).map((r) => r.id)
    const h = ids.length * unit
    const p = port('source:' + name, name, palette[i % palette.length], ids, 111, y + (h + gap) / 2)
    y += h + gap
    return p
  })
  const endX = (i: number) => x(i) + (i === 0 ? 62 : 31)
  const stops: (Port & { caption: string })[] = []
  const edges = new Map<Port, Map<Port, string[]>>()
  function join(a: Port, b: Port, id: string) {
    if (!edges.has(a)) edges.set(a, new Map())
    const next = edges.get(a)!
    if (!next.has(b)) next.set(b, [])
    next.get(b)!.push(id)
  }
  const sourceMap = new Map(sources.map((s) => [s.label, s]))
  const lookup = new Map(main.map((p, i) => [p.label, i]))
  for (const row of rows) {
    let last = sourceMap.get(row.source)!
    let index = 0
    for (const name of row.steps) {
      index = lookup.get(name)!
      const target = main[index]
      join(last, target, row.id)
      last = target
    }
    if (row.stop) {
      const key = 'end:' + index + ':' + row.stop.label
      let stop = stops.find((p) => p.key === key)
      if (!stop) {
        const label = steps[index].label + ' · ' + row.stop.label
        const p = port(key, label, row.stop.color, [], endX(index), 0)
        stop = Object.assign(p, { caption: row.stop.label })
        stops.push(stop)
      }
      stop.ids.push(row.id)
      stop.size = stop.ids.length * unit
      join(last, stop, row.id)
    }
  }
  // Terminal nodes share a column and get a full band of their own.
  let height = 268
  stops.sort((a, b) => a.caption.localeCompare(b.caption))
  for (const [i] of main.entries()) {
    let top = i === 0 ? 264 : 228
    for (const stop of stops.filter((s) => s.x === endX(i))) {
      stop.y = top + Math.max(0, 26 - stop.size) / 2
      top += Math.max(stop.size, 26) + 7
      height = Math.max(height, top)
    }
  }
  for (const a of [...sources, ...main]) {
    const targets = edges.get(a)
    if (!targets) continue
    for (const [b, ids] of [...targets].sort(([l], [r]) => l.y - r.y)) {
      const h = unit * ids.length
      const ay = a.y + a.outgoing,
        by = b.y + b.incoming
      a.outgoing += h
      b.incoming += h
      const dx = b.x - a.x
      const skipped = dx > stepWidth * 1.4
      const path = skipped
        ? `M${a.x} ${ay} C${a.x + 65} 0 ${b.x - 65} 0 ${b.x} ${by} v${h} C${b.x - 65} ${h} ${a.x + 65} ${h} ${a.x} ${ay + h}Z`
        : `M${a.x} ${ay} C${a.x + dx * 0.55} ${ay} ${b.x - dx * 0.55} ${by} ${b.x} ${by} v${h} C${b.x - dx * 0.55} ${by + h} ${a.x + dx * 0.55} ${ay + h} ${a.x} ${ay + h}Z`
      streams.push({
        key: JSON.stringify([a.key, b.key]),
        label: b.key.startsWith('end:') ? b.label : a.label + ' → ' + b.label,
        ids,
        path,
        from: a.color,
        color: b.color,
      })
    }
  }
  return { width, height, main, sources, stops, streams, groups: [...ports, ...streams] }
}
