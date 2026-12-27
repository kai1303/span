import { Matrix4, Vector3 } from 'three'
import type { Grid, Day } from '../isometric.ts'

export type Size = { width: number; height: number }
export type Point = { x: number; y: number }
export const home = { yaw: 0.43, tilt: 0.46, zoom: 1, x: 0, y: 0 }
export type Camera = typeof home
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

export function rotate(start: Camera, dx: number, dy: number) {
  return { ...start, yaw: start.yaw + dx * 0.009, tilt: clamp(start.tilt - dy * 0.007, 0.22, 1.36) }
}

// Zoom about a screen point relative to the viewport center.
export function zoomAt(start: Camera, factor: number, point: Point, size: Size) {
  const zoom = clamp(start.zoom * factor, 1, 3.5)
  const pan = (offset: number, anchor: number, extent: number) => {
    const limit = ((zoom - 1) * extent) / 2
    return clamp(anchor + ((offset - anchor) * zoom) / start.zoom, -limit, limit)
  }
  return { ...start, zoom, x: pan(start.x, point.x, size.width), y: pan(start.y, point.y, size.height) }
}

// Orthographic camera. Project the two ground vectors and world up once per frame.
export function project(grid: Grid, size: Size, pose: Camera, focus?: Day, progress = 0) {
  const { width, height } = size
  const yaw = grid.depth ? pose.yaw : 0,
    tilt = grid.depth ? pose.tilt : Math.PI / 2
  const rotation = new Matrix4().makeRotationX(tilt).multiply(new Matrix4().makeRotationY(-yaw))
  const week = new Vector3(1, 0, 0).applyMatrix4(rotation)
  const day = new Vector3(0, 0, 1).applyMatrix4(rotation)
  const up = new Vector3(0, 1, 0).applyMatrix4(rotation)
  const rise = grid.depth ? up.y * 1.52 : 0
  const spanX = Math.abs(week.x) * grid.weeks + Math.abs(day.x) * 7
  const spanY = Math.abs(week.y) * grid.weeks + Math.abs(day.y) * 7 + rise
  const unit = Math.min((Math.max(width, 120) - 86) / spanX, (height - 55) / spanY, 54)
  const mix = focus ? progress : 0
  const scale = unit * (pose.zoom + (Math.max(2, pose.zoom) - pose.zoom) * mix)
  const base = (x: number, z: number) =>
    week
      .clone()
      .multiplyScalar(x - grid.weeks / 2)
      .addScaledVector(day, z - 3.5)
  const target = focus ? base(focus.x + 0.5, focus.y + 0.5) : new Vector3()
  const cx = width / 2 + pose.x * (1 - mix) + (width * -0.21 - target.x * scale) * mix
  const cy = height / 2 + ((rise * scale) / 2 + pose.y) * (1 - mix) + (target.y * scale + height * 0.29) * mix
  const pos = (x: number, z: number) => {
    const p = base(x, z)
    return { x: cx + p.x * scale, y: cy - p.y * scale, depth: p.z }
  }
  // Face winding changes at each quarter turn. Start at the farthest corner.
  const forward = (v: Vector3) => ({ x: v.x * (v.z < 0 ? -1 : 1) * scale, y: Math.abs(v.y) * scale })
  const [a, b] = [forward(week), forward(day)].sort((a, b) => b.x - a.x)
  const faces = { dx: a.x, dy: a.y, sx: b.x, sy: b.y }
  const tiles = grid.days
    .map((d) => {
      const center = pos(d.x + 0.5, d.y + 0.5)
      const h = (d.height / 53) * scale * rise
      return { ...d, center, h, left: center.x - (a.x + b.x) * 0.45, top: center.y - (a.y + b.y) * 0.45 }
    })
    .sort((a, b) => a.center.depth - b.center.depth)
  return { tiles, faces, pos, scale, week, day }
}
export type Scene = ReturnType<typeof project>
