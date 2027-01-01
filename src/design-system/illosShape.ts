// Adapted from Illos free Area chart and Funnel chart. See Illos-LICENSE.txt.
import { churn, soft, type Pen, type Spot } from './IllosField'

/** What the charts share: the shapes their fields are drawn in, and how periods and dates are cut. Change the look here once. */

/** Pixels on each side of a plot, so that a dot on its first or last point is whole. */
export const EDGE = 6
const lerp = (a: number, b: number, k: number) => a + (b - a) * k
/** The value between the points of a line, `k` from 0 to 1 along it. `v` holds `n` of them from `from` on. */
export const along = (v: ArrayLike<number>, k: number, n = v.length, from = 0) => {
  const at = Math.min(1, Math.max(0, k)) * (n - 1)
  const i = Math.min(n - 1, Math.floor(at))
  return lerp(v[from + i] ?? 0, v[from + Math.min(n - 1, i + 1)] ?? 0, at - i)
}
/** The same line in `n` points, so that a week and a quarter can turn into each other. With more points than that, each one is the highest near it: a spike of one day stays. */
export const resample = (points: number[], n: number) => {
  const step = (points.length - 1) / (n - 1)
  return Array.from({ length: n }, (_, i) =>
    step > 1
      ? Math.max(...points.slice(Math.max(0, Math.round((i - 0.5) * step)), Math.round((i + 0.5) * step) + 1))
      : points.length
        ? along(points, i / (n - 1))
        : 0,
  )
}

/** The slivers under a line, in even steps: widest right below it, down to a hair at the foot. A slow light passes through. */
export function under({ x, y, h, t }: Spot, high: number, lit = 1) {
  // A cell that only just touches the line stays, and `cap` cuts it.
  const up = 1 - (y - 4) / h
  if (high <= 0.004 || high * h < (1 - y / h) * h - 4) return 0
  const k = Math.min(1, Math.max(0, up / Math.max(high, 0.02)))
  const flow = churn(x * 0.018 - t * 0.22, y * 0.02 + t * 0.05) - 0.5
  return Math.max(0.1, (0.1 + 0.78 * k ** 1.5 + flow * 0.12) * lerp(0.42, 1, lit))
}
/** Puts `n` points of a line on the pen. `from` and `to` are pixels. */
export function trail({ ctx, h }: Pen, high: (k: number) => number, n: number, from: number, to: number) {
  ctx.beginPath()
  for (let i = 0; i < n; i++) ctx.lineTo(from + ((to - from) * i) / (n - 1), (1 - high(i / (n - 1))) * h)
}
/** Cuts what stands over a line, and draws the line. */
export function cap(
  pen: Pen,
  high: (k: number) => number,
  n: number,
  from: number,
  to: number,
  colour = '--r2',
) {
  const { ctx } = pen
  trail(pen, high, n, from, to)
  ctx.lineTo(to, -2)
  ctx.lineTo(from, -2)
  ctx.closePath()
  ctx.globalCompositeOperation = 'destination-out'
  ctx.fill()
  ctx.globalCompositeOperation = 'source-over'
  trail(pen, high, n, from, to)
  Object.assign(ctx, { lineWidth: 2, lineJoin: 'round', lineCap: 'round', strokeStyle: pen.colour(colour) })
  ctx.stroke()
}
/** A dot on a line, with a ring of the card around it. */
export function dot({ ctx, colour }: Pen, x: number, y: number, fill = '--r2', r = 3.5) {
  for (const [size, ink] of [
    [r + 2, colour('--illos-ground') || colour('--card')],
    [r, colour(fill)],
  ] as const) {
    ctx.beginPath()
    ctx.arc(x, y, size, 0, Math.PI * 2)
    ctx.fillStyle = ink
    ctx.fill()
  }
}

/** Where a stream that narrows is at `x`: which step, how far along it, and half its height. */
const streamAt = (x: number, w: number, h: number, of: (i: number) => number, n: number) => {
  const i = Math.max(0, Math.min(n - 1, Math.floor((x / w) * n)))
  const k = Math.max(0, (x / w) * n - i)
  return {
    i,
    k,
    half: Math.max(3, (h / 2 - 2) * lerp(of(i), i < n - 1 ? of(i + 1) : of(i), soft(0.42, 1, k))),
  }
}
/** Steps that keep fewer and fewer. `of` is the share that reaches a step; `loss(i)` turns what falls out after step `i` amber, 0 to 1. `cutFunnel` cleans its edges. */
export function funnel(
  { x, y, w, h, t }: Spot,
  of: (i: number) => number,
  n: number,
  loss: (i: number) => number,
) {
  const { i, k, half } = streamAt(x, w, h, of, n)
  const off = Math.abs(y - h / 2)
  // Lights run along the stream, each on its own line.
  if (off < half + 4) return 0.3 + soft(0.45, 0.95, churn(x * 0.022 - t * 0.9, y * 1.7)) * 0.6
  // The ones who leave come off the edge as it narrows, drift on past the step and thin out.
  const j = k > 0.42 ? i : i - 1
  if (j < 0 || j >= n - 1) return 0
  const [far, old] = [((x / w) * n - j - 0.42) / 0.8, (h / 2 - 2) * of(j)]
  if (far > 1 || off > old) return 0
  const fall = churn(x * 0.05 - t * 0.6, off * 0.08 - t * 0.5 + j * 5)
  const d = (0.2 + soft(0.25, 0.8, fall) * 0.5) * soft(0, 0.12, far) * soft(1, 0.3, far)
  return loss(j) > 0.5 ? -d : d * 0.5
}
/** Cuts the edges of the stream, and draws a bar where each step starts. */
export function cutFunnel(pen: Pen, of: (i: number) => number, n: number, lit: (i: number) => number) {
  const { ctx, w, h, colour } = pen
  for (const side of [1, -1]) {
    ctx.beginPath()
    for (let x = 0; x <= w; x += 3) ctx.lineTo(x, h / 2 + side * (streamAt(x, w, h, of, n).half + 4))
    ctx.globalCompositeOperation = 'destination-out'
    ctx.lineWidth = 8
    ctx.stroke()
  }
  ctx.globalCompositeOperation = 'source-over'
  for (let i = 0; i < n; i++) {
    const half = Math.max(3, (h / 2 - 2) * of(i)) + 1
    ctx.globalAlpha = 0.45 + 0.55 * lit(i)
    ctx.fillStyle = colour('--r1')
    ctx.beginPath()
    ctx.roundRect((w / n) * i, h / 2 - half, 3.5, half * 2, 1.75)
    ctx.fill()
  }
}

export function lines(top: number) {
  const n = [4, 3, 5, 2].find((n) => Number.isInteger(top / n)) ?? 1
  return Array.from({ length: n + 1 }, (_, i) => 1 - i / n)
}
/** A round number at or a little over `n`, for the top of an axis. Half of it is round too. */
export function roof(n: number) {
  if (!(n > 0)) return 1
  const unit = 10 ** Math.floor(Math.log10(n))
  return unit * ([1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find((s) => s * unit >= n * 0.9999) ?? 10)
}
