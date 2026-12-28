import { useId } from 'react'
import { useReducedMotion } from 'motion/react'

/** Small transitions for dense controls. Keep focus rings immediate in CSS. */
export function useControlMotion() {
  const reduced = !!useReducedMotion()
  const transition = { duration: reduced ? 0 : 0.16, ease: 'easeOut' as const }
  const press = { whileTap: { opacity: 0.75 }, transition: { duration: reduced ? 0 : 0.1 } }
  return {
    reduced,
    transition,
    update: {
      initial: reduced ? (false as const) : { opacity: 0.55, y: 2 },
      animate: { opacity: 1, y: 0 },
      transition,
    },
    reveal: {
      initial: reduced ? (false as const) : { opacity: 0, y: 4 },
      animate: { opacity: 1, y: 0 },
      exit: { opacity: 0, y: reduced ? 0 : -3 },
      transition,
    },
    // Motion can capture the CSS hover color as its resting value. Keep fills in CSS.
    interactive: { ...press, 'data-motion-control': true },
    interactiveRow: { ...press, 'data-motion-row': true },
  }
}

export function useSelectionMotion() {
  const group = useId()
  const { reduced, transition } = useControlMotion()
  return { layoutId: reduced ? undefined : group, transition, className: 'ds-selection', 'aria-hidden': true }
}
