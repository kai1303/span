import { useLayoutEffect, useMemo, useRef } from 'react'
import { motion, animate, useInView, useMotionValue, useReducedMotion, useTransform } from 'motion/react'

// Watch the fixed plot, not the marks that start at zero size.
export function usePlotEntrance() {
  const ref = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const visible = useInView(ref, { once: true, initial: !!reduced })
  return { ref, ready: reduced || visible }
}

// Draw across the plot without moving labels or changing the scale.
export function useChartSweep() {
  const reduced = useReducedMotion()
  return (index: number) =>
    reduced
      ? {}
      : {
          initial: { clipPath: 'inset(0% 100% 0% 0%)' },
          whileInView: { clipPath: 'inset(0% 0% 0% 0%)', transitionEnd: { clipPath: 'none' } },
          viewport: { once: true },
          transition: { duration: 0.48, delay: Math.min(index, 4) * 0.045, ease: 'easeOut' as const },
        }
}

// Reveal once on scroll.
export function useChartReveal() {
  const reduced = useReducedMotion()
  if (reduced) return {}
  return {
    initial: { opacity: 0, y: 5 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true },
    transition: { duration: 0.32, ease: 'easeOut' as const },
  }
}

// Keep dot positions fixed during inspection, including when focus moves by keyboard.
export function useChartEmphasis(disabled = false) {
  const reduced = useReducedMotion()
  const emphasis = disabled ? undefined : { filter: 'brightness(1.16)' }
  return {
    initial: false as const,
    animate: { filter: 'brightness(1)' },
    whileHover: emphasis,
    whileFocus: emphasis,
    transition: { duration: reduced ? 0 : 0.16, ease: 'easeOut' as const },
  }
}

// Coordinates are fractions of the plot width. Jump to the first inspected point,
// ease between points and stop moving while the highlight fades in place.
export function useChartCursor(at: number | null, through?: number | null) {
  const reduced = useReducedMotion()
  const position = useMotionValue(0)
  const boundary = useMotionValue(0)
  const end = through === undefined ? position : boundary
  const opacity = useMotionValue(0)
  const left = useTransform(position, (x) => x * 100 + '%')
  const redrawOn = useMemo(
    () => (end === position ? [position, opacity] : [position, end, opacity]),
    [position, end, opacity],
  )
  const tracking = useRef(false)
  const visible = at != null
  useLayoutEffect(() => {
    function follow(value: typeof position, x: number | null) {
      if (x == null) value.stop()
      else if (reduced || !tracking.current) value.jump(x)
      else if (value.get() !== x || value.isAnimating())
        animate(value, x, { duration: 0.11, ease: 'easeOut' })
    }
    follow(position, at)
    if (through !== undefined) follow(boundary, through)
    tracking.current = at != null
  }, [at, through, position, boundary, reduced])
  useLayoutEffect(() => {
    const value = visible ? 1 : 0
    if (reduced) opacity.jump(value)
    else animate(opacity, value, { duration: visible ? 0.08 : 0.14, ease: 'easeOut' })
  }, [visible, opacity, reduced])
  return { position, end, left, opacity, redrawOn }
}

// Keep a single readout in place. Moving between marks should never restart an entrance effect.
export function ChartReadout({
  active,
  children,
  className,
}: {
  active: boolean
  children: React.ReactNode
  className?: string
}) {
  const reduced = useReducedMotion()
  return (
    <motion.small
      className={className}
      role="status"
      initial={false}
      animate={{ opacity: active ? 1 : 0.86 }}
      transition={{ duration: reduced ? 0 : 0.14, ease: 'easeOut' }}
    >
      {children}
    </motion.small>
  )
}
