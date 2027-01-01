import { declaration } from './modelEvidence.ts'
import type { Entry, Model } from './projection'
import type { Architecture } from './understanding'

function references(row: Entry) {
  return (row.symbol!.fields ?? []).flatMap(({ name, reference }) => {
    if (reference) return [reference.toLowerCase()]
    const key = name.replace(/(?:_ids?|Ids?|IDs?)$/, '')
    return key && key !== name ? [key.toLowerCase()] : []
  })
}

// Declarations often have no call edges. Include likely targets and referrers
// so zooming from either side of a model relationship works.
export function nearbyModels(
  graph: Architecture,
  model: Model,
  symbols: Map<number, Entry>,
  focus: number,
  seeds: Entry[],
) {
  const node = graph.nodes[focus]
  const roots = new Set(seeds)
  if (node.kind === 'Domain model') roots.add(symbols.get(node.evidence[0])!)
  const local = new Set<Entry>()
  for (const root of roots) {
    for (const path of [root.file!.path, ...root.file!.imports.slice(0, 6)]) {
      for (const id of model.entries.get('file:' + path)?.children ?? []) {
        const row = model.entries.get(id)!
        if (declaration(row.symbol!.kind, row.symbol!.test)) local.add(row)
      }
    }
  }
  const types = [...roots].filter((r) => declaration(r.symbol!.kind, r.symbol!.test))
  const names = new Set(types.map((r) => r.name.toLowerCase()))
  const anchors = types.length ? types : [...local].slice(0, 4)
  const targets = new Set(anchors.flatMap(references))
  const related = new Set<Entry>()
  if (types.length || targets.size) {
    for (const row of model.layers.Symbols) {
      if (!declaration(row.symbol!.kind, row.symbol!.test)) continue
      if (targets.has(row.name.toLowerCase()) || references(row).some((name) => names.has(name)))
        related.add(row)
    }
  }
  const ranked = new Set([...anchors, ...[...local].filter((row) => related.has(row)), ...related, ...local])
  return [...ranked].slice(0, 14)
}
