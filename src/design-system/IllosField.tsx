// Adapted from Illos free Area chart and Funnel chart. See Illos-LICENSE.txt.
import { useEffect, useRef } from 'react'
import { cancelFrame, frame as motionFrame, type MotionValue } from 'motion/react'

/*
 * An animated Illos illustration in the Shader style, drawn from your numbers. You say how dense the field is at a
 * point; it draws the slivers: deep and wide where it is dense, down to a hair where it is thin, each with its own
 * grain. It rests off screen, and holds still for people who ask for less motion.
 */

export type Spot = {
  /** Pixels from the left and from the top. */
  x: number
  y: number
  w: number
  h: number
  /** Seconds, always running. */
  t: number
  /** Seconds since `run` last changed. */
  since: number
  /** `to`, easing after every change. */
  v: Float32Array
}
/** What `over` draws with: the canvas, its size, the eased numbers, and any colour of the card by its variable. */
export type Pen = Pick<Spot, 'w' | 'h' | 't' | 'since' | 'v'> & {
  ctx: CanvasRenderingContext2D
  colour: (name: string) => string
}
export type ShaderFieldProps = {
  /** 1 is the densest, under 0.1 is empty. Below zero is the same in amber, for what needs attention. */
  field: (at: Spot) => number
  /** The numbers the field is drawn from. They ease to what you pass next. */
  to: number[]
  /** Already animated inputs read by the field. Repaint without a second easing pass. */
  redrawOn?: readonly MotionValue<number>[]
  /** Change it to start `since` again, for something that happens once. */
  run?: number
  /** Keep the field's clock moving while visible, even after its data settles. */
  continuous?: boolean
  /** Runs after the slivers are drawn, for a line, a dot or a clean edge that moves with them. */
  over?: (pen: Pen) => void
  grid?: readonly [number, number, number]
  className?: string
}

const CRISP = [5, 8, 6.2] as const
export const STEPS = [
  [0.82, 2.7, 1, 0],
  [0.62, 2.4, 1, 1],
  [0.44, 1.9, 1, 2],
  [0.26, 1.4, 0.8, 2],
  [0.08, 1, 0.5, 2],
] as const

const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}
const ease = (f: number) => f * f * (3 - 2 * f)
/** Smooth noise from 0 to 1, for water, haze and anything that churns. */
export const churn = (x: number, y: number) => {
  const [i, j] = [Math.floor(x), Math.floor(y)]
  const [u, v] = [ease(x - i), ease(y - j)]
  const [a, b] = [hash(i, j), hash(i, j + 1)]
  return (a + (hash(i + 1, j) - a) * u) * (1 - v) + (b + (hash(i + 1, j + 1) - b) * u) * v
}
/** From 0 to 1 as `x` goes from `a` to `b`, soft at both ends. */
export const soft = (a: number, b: number, x: number) => ease(Math.min(1, Math.max(0, (x - a) / (b - a))))
/** 1 at the middle, thinning out over about `r`. */
export const glow = (d: number, r: number) => Math.exp(-((d / r) ** 2))

export function ShaderField({
  field,
  to,
  redrawOn,
  run = 0,
  over,
  grid = CRISP,
  className = '',
  continuous = false,
}: ShaderFieldProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const now = useRef({ field, to, run, over })
  now.current = { field, to, run, over }
  const redraw = useRef<() => void>(() => {})
  useEffect(() => {
    redraw.current()
  })
  useEffect(() => {
    const el = canvas.current
    const win = el?.ownerDocument.defaultView
    const ctx = el?.getContext('2d')
    if (!el || !win || !ctx) return undefined
    const still = win.matchMedia('(prefers-reduced-motion: reduce)')
    const dark = win.matchMedia('(prefers-color-scheme: dark)')
    let [raf, last, t, since, ran, shown] = [0, 0, 4, 99, now.current.run, false]
    let v = Float32Array.from(now.current.to, () => 0)
    let ink: string[] = []
    let named: Record<string, string> = {}
    const colour = (name: string) => (named[name] ??= win.getComputedStyle(el).getPropertyValue(name).trim())
    const [col, row, tall] = grid
    const colours = () => {
      const css = win.getComputedStyle(el)
      ink = ['--r1', '--r2', '--r3', '--r4', '--slow'].map((n) => css.getPropertyValue(n).trim())
      named = {}
    }
    const paint = () => {
      const { field: at, to: aim } = now.current
      if (v.length !== aim.length) v = Float32Array.from(aim, (n, i) => v[i] ?? n)
      const [w, h] = [el.clientWidth, el.clientHeight]
      if (!w || !h) return // in a closed tab
      const [cols, rows] = [Math.floor(w / col), Math.floor(h / row)]
      const left = (w - cols * col) / 2 + col / 2
      ctx.clearRect(0, 0, w, h)
      const spot: Spot = { x: 0, y: 0, w, h, t, since, v }
      for (let c = 0; c < cols; c++)
        for (let r = 0; r < rows; r++) {
          spot.x = left + c * col
          spot.y = r * row + row / 2
          const d = at(spot)
          const step = STEPS.find((s) => Math.abs(d) >= s[0])
          if (!step) continue
          ctx.globalAlpha = step[2]
          ctx.fillStyle = ink[d < 0 ? 4 : step[3]]!
          ctx.fillRect(spot.x - step[1] / 2, r * row + (row - tall) / 2, step[1], tall)
        }
      ctx.globalAlpha = 1
      ctx.save()
      now.current.over?.({ ctx, w, h, t, since, v, colour })
      ctx.restore()
    }
    // Static charts only need frames while their data or selection is easing.
    let until = 0
    const frame = (time: number) => {
      if (time >= until) {
        v = Float32Array.from(now.current.to)
        paint()
        raf = 0
        return
      }
      raf = win.requestAnimationFrame(frame)
      if (time - last < 32) return // thirty a second is enough for a haze
      const dt = Math.min(0.1, (time - last) / 1000)
      last = time
      t += dt
      since += dt
      if (now.current.run !== ran) [ran, since] = [now.current.run, 0]
      const k = 1 - Math.exp(-dt * 7)
      now.current.to.forEach((n, i) => (v[i] = (v[i] ?? n) + (n - (v[i] ?? n)) * k))
      paint()
    }
    const go = () => {
      win.cancelAnimationFrame(raf)
      raf = 0
      if (shown && !still.matches && !(continuous && el.ownerDocument.hidden)) {
        until = continuous ? Infinity : win.performance.now() + 900
        raf = win.requestAnimationFrame(frame)
      } else if (still.matches) {
        v = Float32Array.from(now.current.to)
        paint()
      }
    }
    let previous = now.current.to
    redraw.current = () => {
      const target = now.current.to
      if (target.length !== previous.length || target.some((n, i) => n !== previous[i])) go()
      previous = target
    }
    const ro = new win.ResizeObserver(() => {
      const dpr = Math.min(2, win.devicePixelRatio || 1)
      el.width = Math.round(el.clientWidth * dpr)
      el.height = Math.round(el.clientHeight * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      paint()
    })
    const io = new win.IntersectionObserver(([e]) => {
      shown = Boolean(e?.isIntersecting)
      go()
    })
    // Coalesce cursor position, range and opacity updates into one canvas paint.
    const unsubscribe = redrawOn?.map((value) =>
      value.on('change', () => {
        if (shown && !el.ownerDocument.hidden) motionFrame.render(paint)
      }),
    )
    const theme = () => {
      colours()
      paint()
    }
    const mo = new win.MutationObserver(theme)
    colours()
    ro.observe(el)
    io.observe(el)
    mo.observe(el.ownerDocument.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    })
    still.addEventListener('change', go)
    if (continuous) el.ownerDocument.addEventListener('visibilitychange', go)
    dark.addEventListener('change', theme)
    return () => {
      cancelFrame(paint)
      unsubscribe?.forEach((stop) => stop())
      win.cancelAnimationFrame(raf)
      redraw.current = () => {}
      ro.disconnect()
      io.disconnect()
      mo.disconnect()
      still.removeEventListener('change', go)
      if (continuous) el.ownerDocument.removeEventListener('visibilitychange', go)
      dark.removeEventListener('change', theme)
    }
  }, [grid, continuous, redrawOn])
  return <canvas ref={canvas} aria-hidden="true" className={'ds-illos-field ' + className} />
}
