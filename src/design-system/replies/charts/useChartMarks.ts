import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useInView, useMotionValue, useReducedMotion, type SVGMotionProps } from 'motion/react'
export function motionTransition(reduced: boolean | null, duration = 0.18) {
  return { duration: reduced ? 0 : duration, ease: [0.2, 0, 0, 1] as const }
}
export function tooltipPosition(
  anchor: { x: number; y: number },
  size: { width: number; height: number },
  bounds: { width: number; height: number },
) {
  const x = Math.max(8, Math.min(anchor.x + 12, bounds.width - size.width - 8))
  const below = anchor.y + 14
  const y = below + size.height <= bounds.height - 8 ? below : anchor.y - size.height - 14
  return { x, y: Math.max(8, Math.min(y, Math.max(8, bounds.height - size.height - 8))) }
}
type ActiveMark = { id: string; text: string }
export type ChartContext = {
  width: number
  height: number
  visible: boolean
  transition: ReturnType<typeof motionTransition>
  emphasized: (id: string) => boolean
  mark: (id: string, label: string) => SVGMotionProps<SVGGElement> & { 'data-chart-mark': string }
}
// Offscreen exports render at a stable width, in their final animation state.
export const ChartExportWidth = createContext<number | null>(null)

export function useChartMarks(height: number, rows: readonly (readonly (string | number)[])[]) {
  const ref = useRef<HTMLDivElement>(null),
    tipRef = useRef<HTMLDivElement>(null)
  const anchor = useRef({ x: 0, y: 0 }),
    tipSize = useRef({ width: 0, height: 0 })
  const exportWidth = useContext(ChartExportWidth)
  const [width, setWidth] = useState(exportWidth ?? 640)
  const [hovered, setHovered] = useState<ActiveMark | null>(null),
    [focused, setFocused] = useState<ActiveMark | null>(null),
    [pinned, setPinned] = useState<ActiveMark | null>(null)
  const tip = hovered ?? focused ?? pinned
  const tipX = useMotionValue(0),
    tipY = useMotionValue(0)
  const id = useId(),
    tipId = `${id}-tip`,
    hintId = `${id}-hint`
  const reduced = useReducedMotion() || exportWidth !== null
  const seen = useInView(ref, { once: true, amount: 0.1 })
  const clear = () => {
    setHovered(null)
    setFocused(null)
    setPinned(null)
  }
  const position = () => {
    const pos = tooltipPosition(anchor.current, tipSize.current, { width, height })
    tipX.set(pos.x)
    tipY.set(pos.y)
  }
  function locate(node: SVGGElement, point?: { clientX: number; clientY: number }) {
    const canvas = ref.current?.getBoundingClientRect()
    if (!canvas) return
    const rect = node.getBoundingClientRect()
    anchor.current = {
      x: (point?.clientX ?? rect.x + rect.width / 2) - canvas.x,
      y: (point?.clientY ?? rect.y + rect.height / 2) - canvas.y,
    }
    position()
  }
  useEffect(() => {
    const node = ref.current
    if (!node || exportWidth !== null) return
    const resize = () => {
      const next = node.getBoundingClientRect().width
      if (next > 0) setWidth(Math.round(next))
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(node)
    return () => observer.disconnect()
  }, [exportWidth])
  // Data/layout changes invalidate a pinned value's label and location.
  useEffect(clear, [rows, width])
  useEffect(() => {
    if (!tip) return
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') clear()
    }
    window.addEventListener('keydown', dismiss)
    return () => window.removeEventListener('keydown', dismiss)
  }, [!!tip])
  useLayoutEffect(() => {
    if (tipRef.current) {
      const rect = tipRef.current.getBoundingClientRect()
      tipSize.current = { width: rect.width, height: rect.height }
      position()
    }
  }, [tip?.id, tip?.text, !!pinned, width])
  const mark = (key: string, text: string): ReturnType<ChartContext['mark']> => ({
    'data-chart-mark': key,
    tabIndex: 0,
    role: 'button',
    'aria-label': text,
    'aria-pressed': pinned?.id === key,
    'aria-describedby': tip?.id === key ? tipId : hintId,
    initial: false,
    animate: { opacity: tip && tip.id !== key ? 0.42 : 1 },
    whileTap: { opacity: 0.65 },
    transition: motionTransition(reduced, 0.16),
    onPointerEnter: (e) => {
      if (e.pointerType === 'touch') return
      locate(e.currentTarget, e)
      setHovered({ id: key, text })
    },
    onPointerMove: (e) => {
      if (e.pointerType !== 'touch' && hovered?.id === key) locate(e.currentTarget, e)
    },
    onPointerLeave: () => setHovered(null),
    onFocus: (e) => {
      locate(e.currentTarget)
      setFocused({ id: key, text })
    },
    onBlur: () => setFocused(null),
    onClick: (e) => {
      locate(e.currentTarget, e.detail ? e : undefined)
      setHovered(null)
      setFocused(null)
      setPinned((old) => (old?.id === key ? null : { id: key, text }))
    },
    onKeyDown: (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        clear()
      } else if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
        e.preventDefault()
        locate(e.currentTarget)
        setHovered(null)
        setFocused(null)
        setPinned((old) => (old?.id === key ? null : { id: key, text }))
      }
    },
  })

  return { ref, tipRef, width, id, hintId, tipId, tip, tipX, tipY, reduced, seen, mark, pinned, setHovered }
}
