import { branches, type Entry, type knowledgeMap } from './knowledgeMap.ts'

export const sectorColors = {
  Delivery: 'var(--negative)',
  Operations: 'var(--positive)',
  Strategy: 'var(--warning)',
  People: 'var(--link)',
  Organization: '#bc9cf5',
  Engineering: '#66b8ef',
  Knowledge: '#d3cc79',
  Communication: '#e79aba',
}

export function graphNodes(nodes: Entry[]) {
  return nodes.map((n) => ({ ...n, color: 'var(--secondary)', sectorColor: sectorColors[n.group] }))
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
