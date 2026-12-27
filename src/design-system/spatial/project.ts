import { tileLabel } from './tileLabel.ts'
import { Matrix4, Vector3 } from 'three'
import { home, type Camera, type Size } from '../home/scene/camera.ts'
import { inspectItems, type Plot, type Vec, type Item } from './model.ts'

export function projectPlot(plot: Plot, pose: Camera, size: Size, selected?: Item, flat = false) {
  const network = plot.kind === 'network'
  const items = selected ? inspectItems(plot, selected) : plot.items
  const tree = plot.kind === 'treemap'
  const bias = tree ? 0.37 : plot.kind === 'ring' ? 0.31 : 0
  const bars = plot.kind === 'bars' && !flat
  const area = plot.kind === 'area' && !flat
  const camera = (bars || area || tree) && selected ? home : pose
  // Align all dates at rest. Dragging spreads the series along the depth axis.
  const spread = Math.min(
    1,
    2 * Math.hypot(Math.sin((camera.yaw - home.yaw) / 2) * 2, camera.tilt - home.tilt),
  )
  const tilt = flat
    ? network
      ? 0
      : Math.PI / 2
    : Math.min(1.5, bars ? camera.tilt * 0.65 : camera.tilt + bias)
  const baseYaw = tree ? 0.13 : home.yaw
  const yaw = flat ? 0 : camera.yaw + (baseYaw - home.yaw)
  const view = new Matrix4().makeRotationX(tilt).multiply(new Matrix4().makeRotationY(-yaw))
  // Cancel the slope of the category axis at rest without flattening the depth axis.
  const slope = bars || area || (tree && !flat) ? Math.sin(tilt) * Math.tan(baseYaw) : 0
  const turn = (p: Vec, shift?: Vec) => {
    const v = new Vector3(...p)
    if (shift) v.add(new Vector3(...shift))
    if (flat) v[network ? 'z' : 'y'] = 0
    // Shift the treemap's top plane uniformly so side faces remain visible at rest.
    const offset = tree ? v.y * 0.32 : 0
    v.applyMatrix4(view)
    v.x -= offset
    return { x: v.x, y: -v.y - slope * v.x, z: v.z }
  }
  const parts = items
    .map((item, index) => {
      const covered = bars && !selected && items[index + 1]?.group === item.group
      const shift: Vec | undefined = area
        ? [0, 0, item.anchor[2] * (spread - 1)]
        : selected
          ? item.explode
          : undefined
      const anchor = turn(item.anchor, shift)
      const faces = item.faces
        .map((f, i) => {
          const points = f.points.map((p) => turn(p, shift))
          const depth = points.reduce((s, p) => s + p.z, 0) / points.length
          return { points, depth, tone: f.tone, i }
        })
        .filter((f) => {
          // Reject rear walls. In projected coordinates the outward loops wind clockwise.
          if (plot.kind === 'area' || f.tone === 1) return !covered
          const [a, b, c] = f.points
          return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0
        })
        .sort((a, b) =>
          plot.kind === 'area'
            ? a.depth - b.depth
            : Number(a.tone === 1) - Number(b.tone === 1) || a.depth - b.depth,
        )
      const depth = faces.length ? faces.reduce((sum, f) => sum + f.depth, 0) / faces.length : anchor.z
      // Sort whole stacks by their base, preserving bottom-to-top reading order within a stack.
      const order = bars
        ? turn([item.anchor[0], 0, 0]).z
        : area
          ? item.anchor[2] * Math.cos(camera.yaw)
          : depth
      return { item, faces, anchor, order, shift }
    })
    .sort((a, b) => a.order - b.order)
  const lines = selected && !area ? [] : (plot.lines ?? [])
  const points = parts.flatMap((p) => (p.faces.length ? p.faces.flatMap((f) => f.points) : [p.anchor]))
  points.push(...lines.flatMap((l) => l.points.map((p) => turn(p))))
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  for (const { x, y } of points) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  const { width, height } = size
  const labelSpace = bars && selected ? Math.min(184, width * 0.6) : 0
  const axis = area
    ? Math.min(width * 0.25, Math.max(...lines.map((l) => (l.label?.length ?? 0) * 7)) + 9)
    : 0
  const center = (width - labelSpace + axis) / 2
  const padding = tree ? 20 : network ? Math.min(width * 0.37, 130) : 40
  const fitX = Math.max(0.1, (width - padding - labelSpace - axis) / (right - left || 1))
  const fitY = Math.max(0.1, (height - (tree ? 26 : network ? 94 : 54)) / (bottom - top || 1))
  const unit = Math.min(fitX, fitY, network ? 83 : 115)
  // Scale categories and values independently so dense time series still fill the available height.
  const scaleX = tree ? Math.min(fitX, unit * 1.65) : (bars && !selected) || area ? Math.min(fitX, 70) : unit
  const scaleY = tree ? Math.min(fitY, unit * 1.25) : (bars && !selected) || area ? Math.min(fitY, 115) : unit
  const zoom = flat || selected ? 1 : pose.zoom
  const pixel = (p: (typeof parts)[number]['anchor']) => ({
    x: center + (p.x - (left + right) / 2) * scaleX * zoom + (zoom === 1 ? 0 : pose.x),
    y:
      height / 2 +
      (p.y - (top + bottom) / 2) * scaleY * zoom +
      (zoom === 1 ? 0 : pose.y) -
      (network ? 10 : 0),
  })
  const path = (points: Parameters<typeof pixel>[0][]) =>
    points
      .map((p) => {
        const { x, y } = pixel(p)
        return x.toFixed(2) + ',' + y.toFixed(2)
      })
      .join(' ')
  const stackLabels = labelSpace
    ? parts
        .map(({ item, faces }) => {
          const corners = faces.flatMap((f) => f.points.map(pixel))
          const ys = corners.map((p) => p.y)
          return { item, x: Math.max(...corners.map((p) => p.x)), y: (Math.max(...ys) + Math.min(...ys)) / 2 }
        })
        .reverse()
    : []
  const shapes = parts.map(({ anchor, item, faces, shift }) => ({
    tile: tree ? tileLabel(faces.find((f) => f.tone === 1)!.points.map(pixel)) : undefined,
    readings: item.readings?.map((r) => ({ ...r, ...pixel(turn(r.point, shift)) })),
    item,
    ...pixel(anchor),
    faces: faces.map((f) => ({ points: path(f.points), tone: f.tone, i: f.i })),
  }))
  const marks =
    selected && !area
      ? []
      : plot.marks?.map((m) => ({ ...pixel(turn(m.point)), label: m.label, total: m.total }))
  return {
    alignedArea: area && spread < 0.001,
    shapes,
    stackLabels,
    marks,
    zoom,
    flat,
    lines: lines.map((l) => ({
      ...l,
      origin: pixel(turn(l.points[0])),
      path: path(l.points.map((p) => turn(p))),
    })),
  }
}
export type Drawing = ReturnType<typeof projectPlot>
