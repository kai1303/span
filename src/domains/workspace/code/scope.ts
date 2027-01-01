import type { Architecture } from './understanding'

// The canvas and each agent request see a subset of the saved map.
// Keep indices in the original coordinate system across every projection.
export const overviewSize = 24
export const overviewLinks = 48
export const conceptLimit = 240
export const relationshipLimit = 480

export function scope(graph: Architecture, priority: number[]) {
  const selected = new Set(priority.slice(0, overviewSize))
  const ids = new Set(selected)
  for (const { from, to } of graph.links) {
    if (ids.size >= overviewSize) break
    if (selected.has(from)) ids.add(to)
    else if (selected.has(to)) ids.add(from)
  }
  for (let i = 0; i < graph.nodes.length && ids.size < overviewSize; i++) ids.add(i)
  const links = graph.links.filter((l) => ids.has(l.from) && ids.has(l.to))
  if (links.length > overviewLinks) {
    const rank = (l: (typeof links)[number]) => Number(selected.has(l.from)) + Number(selected.has(l.to))
    links.sort((a, b) => rank(b) - rank(a))
  }
  return { ids, links: links.slice(0, overviewLinks) }
}

export function matchingConcepts(graph: Architecture, query: string) {
  const words = query.trim().toLowerCase().split(/\s+/)
  return graph.nodes.flatMap((node, id) => {
    const text = [node.name, node.kind, node.summary].join(' ').toLowerCase()
    return words.every((word) => text.includes(word)) ? [id] : []
  })
}
