// Compact rendering of the Illos area chart. See Illos-LICENSE.txt.
import { motion, AnimatePresence } from 'motion/react'
import { useControlMotion } from './motion'
import { useChartCursor } from './ChartMotion'
import { ShaderField, glow, soft } from './IllosField'
import { along, dot, under } from './illosShape'
import './illos-charts.css'

type Props = {
  values: (number | null)[]
  active: number | null
  onInspect: (index: number | null) => void
  top?: number
  variant?: 'line' | 'bars' | 'smooth'
  tone?: 'mint' | 'violet' | 'blue'
}

const grid = [4, 5, 3.5] as const
const inset = 5

/** The containing control owns the accessible name, keyboard cursor and action. */
export function ShaderSparkline({ values, active, onInspect, top, tone = 'mint', variant = 'line' }: Props) {
  const { reduced } = useControlMotion()
  const n = values.length
  const peak = Math.max(1, top ?? 0, ...values.map((v) => v ?? 0))
  const last = Math.max(1, n - 1)
  const inspected = active != null && active >= 0 && active < n
  const cursor = useChartCursor(inspected && variant !== 'bars' ? active / last : null)
  const curve = (k: number) => {
    const i = Math.floor(k * last)
    return variant === 'smooth' ? (i + soft(0, 1, k * last - i)) / last : k
  }
  const heights = values.map((v) => (v ?? 0) / peak)
  return (
    <span
      className="ds-illos ds-spark"
      data-tone={tone}
      data-variant={variant}
      aria-hidden="true"
      onPointerMove={(event) => {
        if (event.pointerType === 'touch') return
        const box = event.currentTarget.getBoundingClientRect()
        if (variant === 'bars') {
          onInspect(Math.max(0, Math.min(n - 1, Math.floor((n * (event.clientX - box.left)) / box.width))))
          return
        }
        const fraction = (event.clientX - box.left - inset) / Math.max(1, box.width - 2 * inset)
        onInspect(Math.round(Math.min(1, Math.max(0, fraction)) * last))
      }}
      onPointerLeave={() => onInspect(null)}
    >
      <AnimatePresence initial={!reduced}>
        <motion.span
          className="ds-spark-layer"
          key={variant + n}
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0 : 0.2 }}
        >
          {variant === 'bars' ? (
            heights.map((height, i) => (
              <motion.i
                key={i}
                initial={reduced ? false : { height: '0%' }}
                animate={{
                  height: height ? height * 100 + '%' : values[i] === 0 ? '2px' : '0px',
                  opacity: inspected && i !== active ? 0.32 : 1,
                }}
                transition={{
                  height: {
                    duration: reduced ? 0 : 0.38,
                    delay: reduced ? 0 : (i / last) * 0.16,
                    ease: 'easeOut',
                  },
                  opacity: { duration: reduced ? 0 : 0.13 },
                }}
              />
            ))
          ) : (
            <ShaderField
              grid={grid}
              redrawOn={cursor.redrawOn}
              to={[...heights, ...values.map((v) => Number(v != null))]}
              field={(spot) => {
                const { x, w, h, v } = spot
                const k = (x - inset) / (w - 2 * inset)
                if (
                  k < 0 ||
                  k > 1 ||
                  values[Math.floor(k * last)] == null ||
                  values[Math.ceil(k * last)] == null
                )
                  return 0
                const height = (along(v, curve(k), n) * (h - 2 * inset)) / h + inset / h
                // Leave a clear edge between the stroke and the first row of slivers.
                if (spot.y < (1 - height) * h + 4 || spot.y > h - inset) return 0
                const lit = 1 - 0.68 * cursor.opacity.get() * (1 - glow((k - cursor.position.get()) * w, 22))
                return under(spot, height, lit) * 0.78
              }}
              over={(pen) => {
                const { ctx, v, w, h, colour } = pen
                const x = (i: number) => inset + ((w - 2 * inset) * i) / last
                const y = (i: number) => h - inset - v[i] * (h - 2 * inset)
                ctx.lineWidth = 1.8
                ctx.lineCap = 'round'
                ctx.lineJoin = 'round'
                ctx.strokeStyle = colour('--r2')
                ctx.beginPath()
                values.forEach((value, i) => {
                  if (value == null) return
                  if (values[i - 1] == null) ctx.moveTo(x(i), y(i))
                  else if (variant === 'smooth')
                    ctx.bezierCurveTo(x(i - 2 / 3), y(i - 1), x(i - 1 / 3), y(i), x(i), y(i))
                  else ctx.lineTo(x(i), y(i))
                })
                ctx.stroke()
                values.forEach((value, i) => {
                  if (value != null && values[i - 1] == null && values[i + 1] == null)
                    dot(pen, x(i), y(i), '--r2', 2)
                })
                const on = cursor.opacity.get()
                if (on > 0) {
                  const k = cursor.position.get()
                  const cx = x(k * last)
                  ctx.globalAlpha = 0.48 * on
                  ctx.fillStyle = colour('--ink')
                  ctx.fillRect(cx - 0.5, 0, 1, h)
                  ctx.globalAlpha = on
                  if (values[Math.round(k * last)] != null)
                    dot(pen, cx, h - inset - along(v, curve(k), n) * (h - 2 * inset), '--r2', 3)
                }
                ctx.globalAlpha = 1 - on
                if (on < 1 && values[last] != null) dot(pen, x(last), y(last), '--r2', 2.5)
              }}
            />
          )}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}
