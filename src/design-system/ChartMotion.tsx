import { useReducedMotion } from 'motion/react'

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
