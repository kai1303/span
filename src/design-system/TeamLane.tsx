// Sliver field and lane adapted from Illos Agent Team (Illos-LICENSE.txt).
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { COL, ROW, TALL, SHADES, hash, zoneWidth, soft, glow, lane, type Spot } from './laneField'
import './run-trace.css'
import './agent-team.css'

export type LaneState = 'working' | 'waiting' | 'done' | 'stopped' | 'error'

// Subscribe once per list, including when the motion preference changes while it is open.
export function useLanePaused(paused: boolean | undefined, reduced: boolean) {
  const [still, setStill] = useState(reduced)
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setStill(preference.matches)
    sync()
    preference.addEventListener('change', sync)
    return () => preference.removeEventListener('change', sync)
  }, [])
  return !!paused || still
}

type LaneProps = {
  state: LaneState
  seed: number
  paused: boolean
  /** Omit for full-width activity. A fraction draws the stage progress variant. */
  fraction?: number
}

export function TeamLane({ state, fraction: stage, seed: position, paused }: LaneProps) {
  const activity = stage === undefined
  // Adding or removing a sibling must not restart this row's dots.
  const initialPosition = useRef(position).current
  const seed = activity ? initialPosition : position
  const redZone = activity && state === 'error'
  const zone = state === 'waiting' || redZone
  const failed = !activity && state === 'error'
  const complete = activity && state === 'done'
  const resting = state === 'done' || state === 'stopped' || failed
  const fraction = stage ?? 1
  const canvas = useRef<HTMLCanvasElement>(null)
  const previous = useRef({ fraction, amount: Number(zone), redZone, resting, t: 4 })
  useLayoutEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const from = previous.current
    const shimmer = !!complete && !paused
    const pulse = !!failed && !paused
    const settling = (shimmer || pulse) && !from.resting
    const delta = Number(zone) - from.amount
    const changingZone = activity && !paused && !from.resting && !resting && delta !== 0
    const useRed = redZone || (changingZone && !zone && from.redZone)
    const start = performance.now()
    const duration = changingZone ? 460 * Math.abs(delta) : failed ? 420 : 510 + (1 - from.fraction) * 210
    const spot: Spot = { x: 0, y: 0, w: 0, h: 0, t: from.t, v: [fraction, Number(zone), Number(resting)] }
    previous.current = { fraction, amount: Number(zone), redZone: useRed, resting, t: spot.t }
    let palette: number[][] = []
    let ink: string[] = []
    let frame = 0
    let last = 0
    const paint = (now: number) => {
      const { w, h } = spot
      const cols = Math.floor(w / COL)
      const rows = Math.floor(h / ROW)
      const left = (w - cols * COL + COL) / 2
      const progress = settling || changingZone ? Math.min(1, Math.max(0, (now - start) / duration)) : 1
      // Reverse from the last painted position if the agent changes state mid-sweep.
      const sweeping = changingZone && progress < 1
      const amount = sweeping ? from.amount + delta * progress : Number(zone)
      previous.current.amount = amount
      spot.v[1] = sweeping ? 0 : amount
      // A success fills the lane. A failure holds the edge at the interrupted stage.
      if (settling) {
        const travel = soft(0, 0.76, progress)
        spot.v[0] = from.fraction + (fraction - from.fraction) * travel
        spot.v[1] = from.amount * (1 - soft(0, 0.3, progress))
        spot.v[2] = soft(0.62, 0.94, progress)
      }
      const span = zoneWidth(w)
      const edge = fraction * w
      const cycle = pulse ? (Math.max(0, now - start) % 2600) / 2600 : 0
      const center = edge * (1 - soft(-0.08, 1.02, cycle))
      const strength = soft(0, 0.16, cycle) * soft(0.96, 0.74, cycle)
      const radius = Math.max(3 * COL, edge * 0.14)
      ctx.clearRect(0, 0, w, h)
      for (let c = 0; c < cols; c++) {
        spot.x = left + c * COL
        const x = spot.x / w
        const distance = edge - spot.x
        if (failed && distance < 0 && progress === 1) break
        // Grow the alert from the right edge and retrace the same path when work resumes.
        const delay = 0.58 * (distance / span)
        const zoneMix = sweeping && distance < span ? soft(delay, delay + 0.42, amount) : 0
        const blend = failed
          ? soft(0, 1, progress) * Number(distance >= 0)
          : complete
            ? soft(0.6 * x, 0.6 * x + 0.4, progress)
            : 0
        const phase = x - now / 4800 + seed * 0.28
        const wave = shimmer && blend > 0 ? (0.5 + 0.5 * Math.cos(2 * Math.PI * phase)) ** 6 : 0
        const echo = strength && strength * glow(spot.x - center, radius)
        const color = failed ? palette[5] : [55 + wave * 105, 197 + wave * 54, 123 + wave * 66]
        const alpha = failed ? 0.54 + echo * 0.46 : 0.9 + wave * 0.1
        if (blend === 1) {
          ctx.fillStyle = failed ? ink[5] : 'rgb(' + color.join(' ') + ')'
          ctx.globalAlpha = alpha
        }
        for (let r = 0; r < rows; r++) {
          let wide: number = failed ? 1.45 + 0.7 * echo : SHADES[0][1]
          if (blend < 1) {
            spot.y = (r + 0.5) * ROW
            const grain = 0.7 + 0.3 * hash(c, r)
            const d = lane(spot, seed, activity) * grain
            const shade = SHADES.findIndex((s) => Math.abs(d) >= s[0])
            if (shade < 0 && !blend && !zoneMix) continue
            const index = d < 0 ? 4 : Math.max(0, shade)
            const solid = shade < 0 ? 0 : d < 0 ? 1 - shade * 0.18 : SHADES[shade][2]
            const width = shade < 0 ? 0 : SHADES[shade][1]
            let mix = blend
            let target = color
            let opacity = alpha
            if (zoneMix) {
              const density = Math.abs(lane(spot, seed, activity, 1)) * grain
              const zoneShade = SHADES.findIndex((s) => density >= s[0])
              wide = zoneShade < 0 ? 0 : SHADES[zoneShade][1]
              opacity = zoneShade < 0 ? 0 : 1 - zoneShade * 0.18
              target = palette[4]
              mix = zoneMix
            }
            wide = width + (wide - width) * mix
            ctx.globalAlpha = solid + (opacity - solid) * mix
            ctx.fillStyle =
              mix === 0
                ? ink[index]
                : 'rgb(' +
                  palette[index]
                    .map((channel, k) => Math.round(channel + (target[k] - channel) * mix))
                    .join(' ') +
                  ')'
          }
          ctx.fillRect(spot.x - wide / 2, r * ROW, wide, TALL)
        }
      }
    }
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      spot.w = el.clientWidth
      spot.h = el.clientHeight
      el.width = Math.round(spot.w * dpr)
      el.height = Math.round(spot.h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const css = getComputedStyle(el)
      ink = [
        '--team-bright',
        '--trace-accent',
        '--team-teal',
        '--team-teal',
        useRed ? '--team-error' : '--trace-warn',
        '--team-error',
      ].map((name) => css.getPropertyValue(name).trim())
      palette = ink.map((color) => {
        ctx.fillStyle = color
        const normalized = ctx.fillStyle
        return normalized.startsWith('#')
          ? [1, 3, 5].map((i) => parseInt(normalized.slice(i, i + 2), 16))
          : (normalized.match(/[0-9.]+/g) ?? []).slice(0, 3).map(Number)
      })
      paint(performance.now())
    }
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      if (now - last < (pulse ? 15 : 32) && !((settling || changingZone) && now - start < duration)) return
      const dt = Math.max(0, Math.min(0.1, (now - (last || start)) / 1000))
      spot.t += dt
      previous.current.t = spot.t
      last = now
      paint(now)
    }
    resize()
    const size = new ResizeObserver(resize)
    size.observe(el)
    const theme = new MutationObserver(resize)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] })
    const visibility = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame)
      if (entry.isIntersecting) frame = requestAnimationFrame(tick)
    })
    if (shimmer || pulse || (!paused && !resting)) visibility.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      visibility.disconnect()
      size.disconnect()
      theme.disconnect()
    }
  }, [fraction, redZone, seed, zone, resting, paused, activity, complete, failed])
  return (
    <canvas
      className="ds-team-lane"
      aria-hidden="true"
      data-activity={activity ? state : undefined}
      ref={canvas}
    />
  )
}
