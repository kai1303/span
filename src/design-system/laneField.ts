// Sliver field and lane adapted from Illos Agent Team (Illos-LICENSE.txt).
export type Spot = { x: number; y: number; w: number; h: number; t: number; v: number[] }

export const [COL, ROW, TALL] = [4.4, 6.6, 5]
// How dense a cell must be for each shade, how wide it draws, and how solid.
export const SHADES = [
  [0.72, 2.1, 1],
  [0.48, 1.6, 1],
  [0.27, 1.15, 1],
  [0.1, 0.75, 0.6],
] as const
export const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}
export const zoneWidth = (width: number) => Math.max(46, width / 4)
const ease = (f: number) => f * f * (3 - 2 * f)
/** Smooth noise from 0 to 1, for water, haze and anything that churns. */
const churn = (x: number, y: number) => {
  const [i, j] = [Math.floor(x), Math.floor(y)]
  const [u, v] = [ease(x - i), ease(y - j)]
  const [a, b] = [hash(i, j), hash(i, j + 1)]
  return (a + (hash(i + 1, j) - a) * u) * (1 - v) + (b + (hash(i + 1, j + 1) - b) * u) * v
}
/** From 0 to 1 as `x` goes from `a` to `b`, soft at both ends. */
export const soft = (a: number, b: number, x: number) => ease(Math.min(1, Math.max(0, (x - a) / (b - a))))
/** 1 at the middle, thinning out over about `r`. */
export const glow = (d: number, r: number) => Math.exp(-((d / r) ** 2))

/** v: how far it is, whether it waits for an answer, whether the running edge is off. */
export function lane({ x, y, w, h, t, v }: Spot, seed: number, activity: boolean, zone = v[1]!) {
  const [done, waiting, rest] = [v[0]! * w, v[1]!, v[2]!]
  const up = Math.abs(y / h - 0.5) * 2
  const span = (activity ? zoneWidth(w) : 46) * zone
  const inZone = zone > 0.04 && x > done - span && x < done + 9
  // Both alerts use the same flowing pattern through the colored edge.
  const run = (activity ? 1 : 1 - waiting) * (1 - rest)
  const past = soft(done + 3, done - 3, x)
  // Long, slow swells. The moving one fades into a still one, so stopping never makes the pattern skip.
  const swell = (at: number) => soft(0.3, 0.85, churn(at, seed * 7 + y * 0.03))
  const flow = swell(x * 0.021 - t * 0.55 + seed * 9) * run + swell(x * 0.021 + seed * 5) * (1 - run) * 0.45
  const body = (0.2 + flow * 0.62) * soft(1.1, 0.5, up) * past
  const head = glow(x - done, 5) * (0.82 + 0.14 * Math.sin(t * 1.8 + seed)) * (1 - rest)
  if (inZone)
    return -Math.max(body, head * zone, soft(done - span, done, x) * soft(1.1, 0.4, up) * past * 0.85)
  return Math.max(body, head)
}
