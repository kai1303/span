import { branches, type Entry, type knowledgeMap } from './knowledgeMap.ts'

export const sectorColors = {
  Delivery: 'var(--negative)',
  Operations: 'var(--positive)',
  Strategy: 'var(--warning)',
  People: 'var(--link)',
  Architecture: '#e79aba',
  Knowledge: '#d3cc79',
  Infrastructure: '#85b5ff',
  Communication: '#65c4ab',
  Product: '#f6a678',
  Code: '#6dd9e1',
  QA: '#add985',
  'CI/CD': '#d49afd',
}

const compact: Partial<Record<Entry['group'], string>> = {
  Infrastructure: 'Infra',
  Architecture: 'Arch',
  Communication: 'Comms',
}

// Reserve space before the degree-based window fills up. A type with only
// isolated records still gets a representative, even in a busy workspace.
export function overviewPriority(model: ReturnType<typeof knowledgeMap>, matches: Entry[]) {
  if (matches.length <= 180) return []
  const best = new Map<string, Entry>()
  const degree = (e: Entry) => model.neighbors.get(e.id)!.length
  for (const node of matches) {
    if (node.claim) continue
    const kind = node.row?.kind ?? node.privateKind ?? node.type
    const previous = best.get(kind)
    if (!previous || degree(node) > degree(previous)) best.set(kind, node)
  }
  const nodes = [...best.values()]
  const allowed = matches === model.all ? model.entries : new Set(matches.map((e) => e.id))
  const ids = new Set(nodes.map((e) => e.id))
  for (const node of nodes) {
    const adjacent = model.neighbors.get(node.id)!
    if (adjacent.some((n) => ids.has(n.id))) continue
    const other = adjacent.find((n) => allowed.has(n.id))
    if (other) ids.add(other.id)
  }
  return [...ids]
}

export function graphNodes(nodes: Entry[]) {
  return nodes.map((n) => ({
    ...n,
    color: 'var(--secondary)',
    sectorColor: sectorColors[n.group],
    shortGroup: compact[n.group],
  }))
}

export function graphFocus(model: ReturnType<typeof knowledgeMap>, entry?: Entry) {
  if (!entry) return
  const relations = new Map<string, string>()
  for (const { id, label } of model.neighbors.get(entry.id) ?? []) {
    const row = model.entries.get(id)?.row
    relations.set(id, label === 'Includes' && row ? (branches[row.kind] ?? label) : label)
  }
  return { title: 'Focus', ids: [entry.id], relations }
}

const historyLimit = 100
export type GraphSelection = { id?: string; history: string[]; pending?: boolean }

export function followNode(current: GraphSelection, id?: string): GraphSelection {
  if (!id || !current.id || current.pending) return { id, history: [] }
  if (current.id === id) return current
  return { id, history: current.history.concat(current.id).slice(-historyLimit) }
}

export function previousNode({ history }: GraphSelection): GraphSelection {
  return { id: history.at(-1), history: history.slice(0, -1) }
}

// Validate against the visible model, not just today's capped window. Following
// a link can legitimately bring a neighbor outside the search results into focus.
export function visibleSelection(current: GraphSelection, entries: Map<string, Entry>): GraphSelection {
  if (!current.id) return current
  // A deep link can arrive before the first sync. Once resolved, a removal is final.
  if (current.pending) return entries.has(current.id) ? { id: current.id, history: [] } : current
  if (!entries.has(current.id)) return { history: [] }
  const history: string[] = []
  for (const id of current.history) {
    if (entries.has(id) && history.at(-1) !== id) history.push(id)
  }
  if (history.at(-1) === current.id) history.pop()
  return history.length === current.history.length ? current : { id: current.id, history }
}

export function graphLinkCounts(links: { from: string; to: string }[]) {
  const counts = new Map<string, number>()
  for (const { from, to } of links) {
    counts.set(from, (counts.get(from) ?? 0) + 1)
    if (to !== from) counts.set(to, (counts.get(to) ?? 0) + 1)
  }
  return counts
}
