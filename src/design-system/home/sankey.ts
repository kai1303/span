export type RibbonNode = { id: string; label: string; color?: string; order?: number }
export type RibbonPath = { id: string; steps: [RibbonNode, RibbonNode, RibbonNode] }
type Group = { key: string; label: string; ids: string[] }
type Block = Group & { node: RibbonNode; top: number; size: number; incoming: number; outgoing: number }
export type Ribbon = Group & { source: Block; target: Block; path: string }

// Each path contributes one unit at every stage, including both sides of the middle node.
export type FourStagePath = { id: string; steps: [RibbonNode, RibbonNode, RibbonNode, RibbonNode] }
export function sankeyLayout(paths: RibbonPath[] | FourStagePath[], compact = false) {
  const stages = Array.from({ length: paths[0]?.steps.length ?? 3 }, (_, i) => i).map((index) => {
    const map = new Map<string, Block>()
    for (const { id, steps } of paths) {
      const node = steps[index]!
      const key = JSON.stringify([index, node.id])
      let block = map.get(node.id)
      if (!block) {
        block = { key, node, label: node.label, ids: [], top: 0, size: 0, incoming: 0, outgoing: 0 }
        map.set(node.id, block)
      }
      block.ids.push(id)
    }
    return [...map.values()].sort(
      (a, b) =>
        (a.node.order ?? 0) - (b.node.order ?? 0) ||
        b.ids.length - a.ids.length ||
        a.label.localeCompare(b.label),
    )
  })
  const count = Math.max(...stages.map((s) => s.length))
  const height = compact
    ? Math.max(280, count * 24)
    : Math.max(92, Math.min(184, paths.length * 28 + 48), count * 43)
  const unit = Math.min(24, (height - (compact ? 14 : 28) * count) / Math.max(1, paths.length))
  for (const blocks of stages) {
    const gap = (height - unit * paths.length) / Math.max(1, blocks.length)
    let y = gap / 2
    for (const block of blocks) {
      block.size = block.ids.length * unit
      block.top = y
      y += block.size + gap
    }
  }
  const records = new Map(paths.map((row) => [row.id, row.steps as RibbonNode[]]))
  const bands = stages.slice(1).map((targets, index) => {
    const ribbons: Ribbon[] = []
    for (const source of stages[index]) {
      for (const target of targets) {
        const ids = source.ids.filter((id) => records.get(id)![index + 1].id === target.node.id)
        if (!ids.length) continue
        const from = source.top + source.outgoing
        const to = target.top + target.incoming
        const thickness = unit * ids.length
        target.incoming += thickness
        source.outgoing += thickness
        const a = from + thickness,
          b = to + thickness
        const path = `M0 ${from} C48 ${from} 52 ${to} 100 ${to} V${b} C52 ${b} 48 ${a} 0 ${a} Z`
        ribbons.push({
          key: JSON.stringify([source.key, target.key]),
          label: source.label + ' → ' + target.label,
          ids,
          source,
          target,
          path,
        })
      }
    }
    return ribbons
  })
  return { height, stages, bands }
}
export type SankeyLayout = ReturnType<typeof sankeyLayout>
export function flowSelection(layout: SankeyLayout, key: string) {
  return layout.stages.flat().find((b) => b.key === key) ?? layout.bands.flat().find((b) => b.key === key)
}
