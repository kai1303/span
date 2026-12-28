import { useLayoutEffect, useRef } from 'react'
import { useAnimate, useReducedMotion } from 'motion/react'

// Animate the existing surface so switching a view never resets focus, scroll or draft state.
export function useViewMotion(key: string | boolean | number, scope: 'view' | 'page' = 'view') {
  const [ref, animate] = useAnimate<HTMLDivElement>()
  const reduced = useReducedMotion()
  const page = scope === 'page'
  const previous = useRef<typeof key | undefined>(page ? undefined : key)
  useLayoutEffect(() => {
    const from = previous.current
    previous.current = key
    const node = ref.current
    if (from === key || reduced || !node || node.hidden) return
    // Ordered views enter from the side of the newly selected segment.
    if (!page && typeof key === 'number' && typeof from === 'number') {
      const animation = animate(
        node,
        { x: [Math.sign(key - from) * 12, 0], opacity: [0.25, 1] },
        { duration: 0.2, ease: 'easeOut' },
      )
      return () => animation.complete()
    }
    const animation = animate(
      node,
      { opacity: [page ? 0.5 : 0.65, 1] },
      page ? { duration: 0.32, ease: [0.25, 0.1, 0.25, 1] } : { duration: 0.16, ease: 'easeOut' },
    )
    return () => animation.complete()
  }, [key, page, reduced, animate, ref])
  return ref
}
