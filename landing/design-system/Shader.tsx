// Illos Hero section, Shield feature and Launch band adapted for Span. See ../Illos-LICENSE.txt.
import { ShaderField, churn, glow, soft, type Spot } from '../../src/design-system/IllosField'

const LANES = 9
// Each feature gets an equal share of the stream. Focus brightens its branch.
function fan({ x, y, w, h, t, v }: Spot, n: number) {
  const foot = h * 0.9
  const p = Math.min(1, y / foot)
  // A curtain of light: gathered under the headline, as wide as the page where it lands.
  const out = soft(-0.06, 1.04, p) ** 1.15
  const lean = (6 * p * (1 - p)) / foot
  const trunk = Math.min(110, w * 0.2)
  const wide = trunk + (w - trunk) * out
  const u = (x - w / 2) / wide + 0.5
  let d = 0

  for (let i = 0; i < n; i++) {
    const size = 1 / n,
      left = i / n,
      on = v[i]
    const c = (u - left) / size

    if (y < foot && c >= 0 && c < 1) {
      const lane = Math.floor(c * LANES)
      const mid = (lane + 0.5) / LANES
      const slope = (left + mid * size - 0.5) * (w - trunk) * lean
      const off = ((c - mid) * size * wide) / Math.hypot(1, slope)
      const key = lane * 3.7 + i * 41
      const packet = soft(0.52, 0.86, churn(y * 0.02 - t * (0.9 + 0.5 * churn(key, 1)), key))
      // Brightest down the middle of its column, more so the more it carries.
      const core = 0.42 + 0.58 * glow(mid - 0.5, 0.3)
      const strength = 1.25 + on * 0.55
      d =
        core *
        strength *
        (glow(off, 2.8) * (0.36 + packet * 0.95) + 0.1 + 0.14 * (1 - out)) *
        soft(0, 0.07, p)
    }
    // Where it lands: a pool that ripples outward, as wide as what arrives.
    const reach = Math.min(w / n / 2.05, 160)
    const r = Math.hypot((x - ((i + 0.5) / n) * w) / reach, (y - foot) / (reach * 0.2))
    if (r < 1.25) {
      const ripple = 0.5 + 0.5 * Math.sin(r * 12 - t * 2.6)
      const pool = soft(1.2, 0.15, r)
      d = Math.max(d, pool * (0.1 + ripple * 0.5 + glow(r, 0.35) * 0.5 + on * 0.15))
    }
  }
  return d
}
function flood({ x, y, w, h, t }: Spot) {
  const load = 0.5
  const wall = w * 0.56
  const bend = wall - 26 * ((y - h / 2) / (h / 2)) ** 2
  const real = glow(y - h * 0.5, h * 0.035)
  let d = 0
  if (x < bend) {
    // The flood: long streaks that pile up in front of the wall.
    const speed = 2.6
    const lane = Math.floor(y / 6.6)
    const streak = churn(x * 0.018 - t * speed * (0.7 + 0.5 * churn(lane, 2)), lane * 0.9)
    d = soft(0.42, 0.82, streak) * soft(0, w * 0.2, x) * 0.85
    d += glow(bend - x, 34) * (0.35 + 0.5 * churn(x * 0.09 + t * 1.4, y * 0.07 - t * 0.7))
  }
  d += real * (0.35 + 0.5 * soft(0.3, 0.7, churn(x * 0.05 - t * 1.5, 9)))
  d += glow(x - bend, 5) * (0.8 + 0.2 * Math.sin(t * 2 + y * 0.03))
  // The server at the end: a column that fills with its load.
  const left = w * 0.9
  if (x > left && x < w * 0.97 && y > h * 0.14 && y < h * 0.86) {
    const full = 1 - (y - h * 0.14) / (h * 0.72)

    if (full < load) return 0.5 + 0.45 * churn(x * 0.12, y * 0.09 + t * 1.2)
    return 0.12
  }
  return x > left - 8 ? d * 0.25 : d
}
function dawn({ x, y, w, h, t }: Spot) {
  const far = 0.33 + 0.15 * Math.sin(t * 0.65),
    mid = w * 0.5
  const reach = Math.max(260, w * 0.44)
  // The rim of something large and bright that comes up from under the band.
  const r = reach * 1.5
  const cy = h + r - h * (0.2 + far * 0.55)
  const out = Math.hypot(x - mid, y - cy) - r
  const haze = churn(x * 0.022 + t * 0.12, y * 0.05 - t * 0.3)
  const rays = churn((Math.atan2(y - cy, x - mid) * r) / 26 + t * 0.25, 3) ** 2
  const body =
    out < 0
      ? 0.2 + haze * 0.3 + glow(out, 34) * 0.55
      : glow(out, 26 + far * 26) * (0.35 + haze * 0.4) + glow(out, 90 + far * 60) * rays * 0.34
  return body * soft(0, w * 0.22, Math.min(x, w - x) + 20)
}

export function Streams({ active }: { active: number }) {
  const focus = [0, 1, 2].map((i) => Number(i === active))
  return <ShaderField field={(at) => fan(at, 3)} to={focus} className="streams" />
}

export function Shield() {
  return <ShaderField field={flood} to={[]} continuous className="shield" />
}

export function Dawn() {
  return <ShaderField field={dawn} to={[]} continuous className="dawn" />
}
