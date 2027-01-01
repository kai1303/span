import type { Concept, Relation, snapshot } from './understanding'
import { conceptLimit, relationshipLimit } from './scope.ts'

// Only concepts whose anchors still match unchanged files are retained by
// snapshot. Reconcile by name and evidence, never by old array positions.
export function restoreBranches(nodes: Concept[], links: Relation[], input: ReturnType<typeof snapshot>) {
  const previous = input.previous
  if (!previous) return
  const inPrompt = new Set(input.context.prior.map((n) => n.name))
  const byName = new Map(nodes.map((n, id) => [n.name.toLowerCase(), id]))
  const restored = new Map<string, number>()
  // snapshot puts confirmations first so an inference cannot displace one.
  for (const prior of input.retained) {
    const key = prior.name.toLowerCase()
    const id = byName.get(key)
    const matches = id !== undefined && nodes[id].evidence.some((n) => prior.evidence.includes(n))
    if (matches) {
      if (prior.confirmed) nodes[id] = prior
      restored.set(prior.name, id)
      continue
    }
    if (!prior.confirmed && (inPrompt.has(prior.name) || id !== undefined)) continue
    if (id !== undefined || nodes.length >= conceptLimit) {
      if (prior.confirmed)
        throw Error('The new map conflicts with a confirmed concept. The saved map was kept.')
      continue
    }
    restored.set(prior.name, nodes.length)
    byName.set(key, nodes.length)
    nodes.push(prior)
  }
  const primary = new Map(
    input.retained.filter((n) => n.kind === 'Domain model').map((n) => [n.name, n.evidence[0]]),
  )
  const pairs = new Set(links.map((l) => l.from + '-' + l.to))
  for (const link of previous.links) {
    if (links.length >= relationshipLimit) break
    const a = previous.nodes[link.from].name
    const b = previous.nodes[link.to].name
    // General rebuilds do not see field evidence. Retain it only for unchanged declarations.
    if (!link.field && inPrompt.has(a) && inPrompt.has(b)) continue
    const from = restored.get(a)
    const to = restored.get(b)
    if (from === undefined || to === undefined || pairs.has(from + '-' + to)) continue
    if (
      link.field &&
      (nodes[from].kind !== 'Domain model' ||
        nodes[to].kind !== 'Domain model' ||
        nodes[from].evidence[0] !== primary.get(a) ||
        nodes[to].evidence[0] !== primary.get(b))
    )
      continue
    links.push({ ...link, from, to })
  }
}
