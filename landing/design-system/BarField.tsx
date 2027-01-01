// Adapted from Illos Bar field. See ../Illos-LICENSE.txt.
// Two moving ridges replace the original blobs. Keep the dithered tiers, pointer wake and tap ripple.
import { useEffect, useRef } from 'react'
import { glow, soft } from '../../src/design-system/IllosField'

const tiers = [
  [0.94, 3.4, '#ffffff'],
  [0.78, 3, '#84ebdd'],
  [0.6, 2.5, '#3fdec9'],
  [0.44, 2.1, '#3fdec9c7'],
  [0.3, 1.7, '#1daf9c'],
  [0.19, 1.4, '#1a7569'],
  [0.1, 1, '#1a75698c'],
  [0.05, 1, '#1a75694d'],
] as const

function mountField(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const wake: { x: number; y: number; time: number }[] = []
  let ripple: (typeof wake)[number] | undefined
  let visible = false
  let raf = 0
  let last = 0
  let width = 0,
    height = 0
  let grain = new Float32Array(0)
  const step = 5,
    pitch = 7

  function paint(time: number) {
    if (!ctx) return
    const t = time / 1000
    ctx.clearRect(0, 0, width, height)
    const paths = tiers.map(() => new Path2D())
    const rows = Math.ceil(height / pitch)
    let cell = 0
    while (wake.length && time - wake[0].time > 900) wake.shift()
    if (ripple && time - ripple.time > 1800) ripple = undefined
    const age = ripple ? (time - ripple.time) / 1000 : 0
    for (let x = 0; x < width; x += step) {
      const u = x / width
      const edge = Math.abs(2 * u - 1)
      const swell = Math.sin(13 * u - t * 0.34 + 1.1)
      const ridge =
        height * (0.73 - 0.43 * edge ** 1.65 + (0.095 * swell + 0.043 * Math.sin(24 * u + t * 0.42)) * edge)
      const low = ridge + height * (0.044 + 0.16 * Math.sin(10 * u + t * 0.24 + 1) * edge)
      const nearby = wake.filter((p) => Math.abs(x - p.x) < 120)
      for (let j = 0; j < rows; j++) {
        const y = j * pitch
        const d = (y - ridge) / height
        const base = (0.51 + 0.13 * swell) * glow(d, 0.022) + 0.31 * glow(d, 0.081) + 0.18 * glow(d, 0.2)
        const second = 0.59 * glow((y - low) / height, 0.023) + 0.18 * glow((y - low) / height, 0.117)
        let response = 0
        for (const p of nearby)
          response = Math.max(
            response,
            glow(Math.hypot(p.x - x, p.y - y), 59) * Math.exp((p.time - time) / 340),
          )
        if (ripple)
          response +=
            glow(Math.hypot(ripple.x - x, ripple.y - y) - age * 520, 30) * 0.75 * Math.exp(-age / 0.75)
        const mask =
          soft(0, 0.22, y / height) * soft(1, 0.71, y / height) * soft(0.32, 0.75, edge * 0.57 + y / height)
        const f = (Math.max(base, second) + 0.15 * Math.min(base, second) + response + grain[cell++]) * mask
        if (f < 0.05) continue
        const tier = tiers.findIndex(([min]) => f >= min)
        const w = tiers[tier][1],
          h = 2 + Math.min(1, f) * 3.6
        paths[tier].rect(x - w / 2, y - h / 2 - response * 2, w, h)
      }
    }
    tiers.forEach(([, , color], i) => {
      ctx.fillStyle = color
      ctx.fill(paths[i])
    })
  }

  function frame(now: number) {
    if (now - last >= 40) {
      last = now
      paint(now)
    }
    raf = requestAnimationFrame(frame)
  }
  function sync() {
    cancelAnimationFrame(raf)
    wake.length = 0
    ripple = undefined
    if (!visible || document.hidden) return
    if (motion.matches) paint(0)
    else raf = requestAnimationFrame(frame)
  }
  const resize = new ResizeObserver(() => {
    width = canvas.clientWidth
    height = canvas.clientHeight
    const ratio = Math.min(2, devicePixelRatio)
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    grain = Float32Array.from({ length: Math.ceil(width / step) * Math.ceil(height / pitch) }, (_, i) => {
      const s = Math.sin(i * 127.1) * 43758.5453
      return (s - Math.floor(s) - 0.5) * 0.15
    })
    sync()
  })
  const view = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    sync()
  })
  function pointer(e: PointerEvent) {
    if (!visible || motion.matches) return
    const box = canvas.getBoundingClientRect()
    const point = { x: e.clientX - box.left, y: e.clientY - box.top, time: performance.now() }
    if (point.y < 0 || point.y > box.height) return
    if (e.type === 'pointerdown') ripple = point
    else if (e.pointerType !== 'touch') {
      if (wake.length >= 6) wake.shift()
      wake.push(point)
    }
  }
  resize.observe(canvas)
  view.observe(canvas)
  motion.addEventListener('change', sync)
  document.addEventListener('visibilitychange', sync)
  window.addEventListener('pointermove', pointer, { passive: true })
  window.addEventListener('pointerdown', pointer, { passive: true })
  return () => {
    cancelAnimationFrame(raf)
    resize.disconnect()
    view.disconnect()
    motion.removeEventListener('change', sync)
    document.removeEventListener('visibilitychange', sync)
    window.removeEventListener('pointermove', pointer)
    window.removeEventListener('pointerdown', pointer)
  }
}

export function BarField() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (canvas.current) return mountField(canvas.current)
  }, [])
  return <canvas className="bar-field" ref={canvas} aria-hidden="true" />
}
