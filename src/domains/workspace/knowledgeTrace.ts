import type { Connection, Entry, knowledgeMap } from './knowledgeMap.ts'

export type Model = ReturnType<typeof knowledgeMap>
export type Trace = { mode: 'Path' | 'Impact'; from?: string; to?: string; people: boolean }
export type Step = { id: string; link: Connection; label: string; depth: number }

// The evidence nodes are citations, not relationship shortcuts. Follow only
// explicit graph assertions and retain the exact link used at every step.
export function traceGraph(model: Model, options: Trace) {
  const { mode, people } = options
  const impact = mode === 'Impact'
  function endpoint(id?: string) {
    const e = id && model.entries.get(id)
    return e && !e.claim ? e : undefined
  }
  const from = endpoint(options.from)
  const to = endpoint(options.to)
  const next = new Map<string, Connection[]>()
  function index(id: string, link: Connection) {
    const list = next.get(id)
    if (list) list.push(link)
    else next.set(id, [link])
  }
  for (const link of model.links) {
    if (!link.relation) continue
    if (impact) {
      if (link.relation === 'dependsOn' || link.relation === 'blockedBy') index(link.to, link)
    } else {
      index(link.from, link)
      index(link.to, link)
    }
  }
  const reached = new Map<string, Step>()
  const queue = from ? [from.id] : []
  for (const id of queue) {
    const depth = (reached.get(id)?.depth ?? 0) + 1
    const entry = model.entries.get(id)!
    if (!impact && !people && id !== from?.id && entry.group === 'People' && entry.row?.kind !== 'meeting')
      continue
    for (const link of next.get(id) ?? []) {
      const reverse = link.to === id
      const other = reverse ? link.from : link.to
      // An import can establish a source path, never a shortcut between two claims.
      if (reverse && entry.source && !from?.source) continue
      if (other === from?.id || reached.has(other)) continue
      reached.set(other, { id: other, link, label: link.labels[reverse ? 1 : 0], depth })
      queue.push(other)
    }
  }
  const steps: Step[] = []
  let current = to && reached.get(to.id)
  while (current) {
    steps.push(current)
    const { link, id } = current
    current = reached.get(link.from === id ? link.to : link.from)
  }
  steps.reverse()
  const marked = to ? steps : impact ? [...reached.values()] : []
  const ids = new Set<string>()
  if (from) ids.add(from.id)
  if (to) ids.add(to.id)
  const links = new Set<Connection>()
  for (const step of marked) {
    ids.add(step.id)
    links.add(step.link)
  }
  return { from, to, steps, reached, ids, links }
}

export type Result = ReturnType<typeof traceGraph>

export function traceTargets(model: Model) {
  const options = model.all.filter((e) => !e.claim)
  const label = (e: Entry) => e.label + ' · ' + e.type
  const names = new Map<string, number>()
  for (const e of options) names.set(label(e), (names.get(label(e)) ?? 0) + 1)
  const ordinals = new Map<string, number>()
  return options.map((e) => {
    const name = label(e)
    const index = (ordinals.get(name) ?? 0) + 1
    ordinals.set(name, index)
    return { value: e.id, label: names.get(name)! > 1 ? name + ' · ' + (e.row ? e.id : index) : name }
  })
}
