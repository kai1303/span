import { sankeyLayout, type FourStagePath, type SankeyMark } from './sankey.ts'

export type TrafficRoute = { steps: string[]; weight: number }
export type TrafficPins = Record<number, string>

export function matchesTraffic(route: TrafficRoute, pins: TrafficPins) {
  return route.steps.every((name, i) => pins[i] == null || pins[i] === name)
}

// Pin one value per column. Picking an incompatible branch starts a new trace.
export function traceTraffic(routes: TrafficRoute[], pins: TrafficPins, start: number, labels: string[]) {
  const next = { ...pins }
  const branch: TrafficPins = {}
  const remove = labels.every((label, j) => pins[start + j] === label)
  labels.forEach((label, j) => {
    if (remove) delete next[start + j]
    else next[start + j] = branch[start + j] = label
  })
  return routes.some((route) => matchesTraffic(route, next)) ? next : branch
}

// Keep one ID per measurement, even when it represents millions of tokens.
export function trafficRibbons(routes: TrafficRoute[], columns: string[][], colors: Record<string, string>) {
  return sankeyLayout(
    routes.map(({ steps, weight }, index): FourStagePath => {
      const step = (i: number) => {
        const name = steps[i]
        const rank = columns[i].indexOf(name)
        return { id: name, label: name, order: rank < 0 ? columns[i].length : rank, color: colors[name] }
      }
      return { id: String(index), weight, steps: [step(0), step(1), step(2), step(3)] }
    }),
  )
}

export type TrafficTrace = {
  routes: TrafficRoute[]
  pins: TrafficPins
  onChange: (pins: TrafficPins) => void
  format: (value: number) => string
}

export function ribbonTrace({ routes, pins, onChange, format }: TrafficTrace, over?: SankeyMark) {
  const names = (mark: SankeyMark) =>
    'source' in mark ? [mark.source.label, mark.target.label] : [mark.label]
  const filtered = routes.map((route) => matchesTraffic(route, pins))
  let preview = filtered
  if (over) {
    const branch = Object.fromEntries(names(over).map((name, j) => [over.column + j, name]))
    const combined = { ...pins, ...branch }
    preview = routes.map((route) => matchesTraffic(route, combined))
    if (!preview.some(Boolean)) preview = routes.map((route) => matchesTraffic(route, branch))
  }
  const amount = (mark: SankeyMark, matches: boolean[]) =>
    format(mark.ids.reduce((sum, id) => sum + (matches[+id] ? routes[+id].weight : 0), 0))
  return {
    inspecting: !!over || Object.keys(pins).length > 0,
    connected: (ids: string[]) => ids.some((id) => preview[+id]),
    pressed: (mark: SankeyMark) => names(mark).every((name, j) => pins[mark.column + j] === name),
    value: (mark: SankeyMark) => amount(mark, filtered),
    previewIds: () => routes.flatMap((_, i) => (preview[i] ? [String(i)] : [])),
    hint: over && amount(over, preview),
    select: (mark?: SankeyMark) => onChange(mark ? traceTraffic(routes, pins, mark.column, names(mark)) : {}),
  }
}

export function trafficLayout(routes: TrafficRoute[], pins: TrafficPins, columns: string[][]) {
  const total = routes.reduce((sum, route) => sum + route.weight, 0)
  const matched = routes.filter((route) => matchesTraffic(route, pins))
  const nodes = columns.map((order, i) => {
    const names = [...new Set(routes.map((route) => route.steps[i]))]
    const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length)
    names.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    return names.map((name, index) => ({
      name,
      y: (index + 0.5) / names.length,
      value: matched.reduce((n, route) => n + (route.steps[i] === name ? route.weight : 0), 0),
    }))
  })
  const links = nodes.slice(1).map((targets, i) =>
    nodes[i].flatMap((source) =>
      targets.flatMap((target) => {
        const onLink = (r: TrafficRoute) => r.steps[i] === source.name && r.steps[i + 1] === target.name
        const weight = routes.reduce((n, r) => n + (onLink(r) ? r.weight : 0), 0)
        if (!weight) return []
        const value = matched.reduce((n, r) => n + (onLink(r) ? r.weight : 0), 0)
        const a = source.y * 100
        const b = target.y * 100
        return [
          {
            labels: [source.name, target.name],
            weight,
            value,
            path: `M0 ${a} C43 ${a} 57 ${b} 100 ${b}`,
          },
        ]
      }),
    ),
  )
  return { total, nodes, links }
}
