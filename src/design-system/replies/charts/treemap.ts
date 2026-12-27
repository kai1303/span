import { hierarchy, treemap, type HierarchyRectangularNode } from 'd3-hierarchy'
import { chartPalette, type TreemapDatum } from './types'
export type TileBounds = { x: number; y: number; width: number; height: number }
export type TreemapTile = {
  id: string
  label: string
  value: number
  color: string
  from: TileBounds
  to: TileBounds
}
export type TreemapGroup = {
  id: string
  label: string
  value: number
  color: string
  bounds: TileBounds
  children: TreemapTile[]
}

// The reference packs a first row by aspect ratio, then puts the remaining categories in a second row.
function categoryRows(
  node: HierarchyRectangularNode<TreemapDatum>,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  const children = node.children ?? []
  let remaining = node.value ?? 0,
    normalizedHeight = 0.6,
    y = y0,
    index = 0,
    rowNumber = 0
  const cost = (row: typeof children, total: number) =>
    Math.max(
      ...row.map((child) => {
        const w = child.value! / total,
          h = (normalizedHeight * total) / remaining
        return Math.max(w / h, h / w)
      }),
    )
  while (index < children.length && remaining > 0) {
    const row = [children[index]!]
    let total = row[0]!.value!
    rowNumber++
    while (index + row.length < children.length) {
      const next = children[index + row.length]!
      if (rowNumber !== 2 && cost([...row, next], total + next.value!) > cost(row, total)) break
      row.push(next)
      total += next.value!
    }
    const height = ((y1 - y) * total) / remaining
    let x = x0
    for (const child of row) {
      const width = ((x1 - x0) * child.value!) / total
      child.x0 = x
      child.x1 = x + width
      child.y0 = y
      child.y1 = y + height
      x += width
    }
    y += height
    normalizedHeight -= (normalizedHeight * total) / remaining
    remaining -= total
    index += row.length
  }
}
export function layoutTreemap(data: readonly TreemapDatum[], width: number, height: number): TreemapGroup[] {
  const valid = data.filter((d) => Number.isFinite(d.value) && d.value > 0)
  if (!valid.length) return []
  // Build the category layout independently from its children so expansion cannot move the category boundary.
  const categories = hierarchy<TreemapDatum>({
    id: 'root',
    label: '',
    value: 0,
    children: valid.map((d) => ({ ...d, children: undefined })),
  })
    .sum((d) => d.value ?? 0)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
  const parents = treemap<TreemapDatum>()
    .size([width, height])
    .tile(categoryRows)
    .paddingInner(5)
    .round(false)(categories)
    .leaves()
  return parents.map((parent, index) => {
    const source = valid.find((d) => d.id === parent.data.id)!
    const color = source.color ?? chartPalette[index % chartPalette.length]!
    const bounds = { x: parent.x0, y: parent.y0, width: parent.x1 - parent.x0, height: parent.y1 - parent.y0 }
    const children = source.children?.filter((d) => Number.isFinite(d.value) && d.value > 0)
    const childData = children?.length
      ? children
      : [{ id: source.id, label: source.label, value: source.value, color }]
    const childRoot = hierarchy<TreemapDatum>({ id: 'root', label: '', value: 0, children: childData })
      .sum((d) => d.value ?? 0)
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
    const tiles = treemap<TreemapDatum>()
      .size([bounds.width, bounds.height])
      .paddingInner(5)
      .round(false)(childRoot)
      .leaves()
    const horizontal = bounds.width >= bounds.height,
      total = childRoot.value ?? 1
    let offset = 0
    return {
      id: source.id,
      label: source.label,
      value: source.value,
      color,
      bounds,
      children: tiles.map((tile) => {
        const child = tile.data,
          length = ((tile.value ?? 0) / total) * (horizontal ? bounds.width : bounds.height)
        const from = horizontal
          ? { x: bounds.x + offset, y: bounds.y, width: length, height: bounds.height }
          : { x: bounds.x, y: bounds.y + offset, width: bounds.width, height: length }
        offset += length
        return {
          id: `${source.id}/${child.id}`,
          label: child.label,
          value: tile.value ?? 0,
          color: child.color ?? color,
          from,
          to: {
            x: bounds.x + tile.x0,
            y: bounds.y + tile.y0,
            width: tile.x1 - tile.x0,
            height: tile.y1 - tile.y0,
          },
        }
      }),
    }
  })
}
export const treemapProgress = (progress: number, delay: number) => {
  const p = Math.max(0, Math.min(1, (progress - delay) / 0.7))
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2
}
