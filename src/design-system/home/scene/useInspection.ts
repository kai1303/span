import { animate, useReducedMotion } from 'motion/react'
import { useLayoutEffect, useRef, useState } from 'react'
import type { Day } from '../isometric'

export function useInspection(selected?: Day) {
  const reduced = useReducedMotion()
  const last = useRef(selected)
  const [progress, set] = useState(0)
  const value = useRef(0)
  useLayoutEffect(() => {
    if (selected) last.current = selected
    const to = selected ? 1 : 0
    const update = (p: number) => {
      value.current = p
      set(p)
    }
    if (reduced || value.current === to) {
      update(to)
      return
    }
    const animation = animate(value.current, to, {
      duration: selected ? 0.42 : 0.3,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: update,
    })
    return () => animation.stop()
  }, [selected?.date, reduced])
  return { focus: selected ?? (progress > 0 ? last.current : undefined), progress }
}
