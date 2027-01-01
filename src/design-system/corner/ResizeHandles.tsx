import { useRef, useState, useEffect, type RefObject } from 'react'
import { fit, initialSize, minimum, resize, type Edge, type Size } from './size'

type Props = {
  panel: RefObject<HTMLDivElement | null>
  size: Size
  change: (value: Size, edge?: Edge) => void
}
type Drag = { x: number; y: number; pointer: number; size: Size }
const edges: Edge[] = ['top', 'left', 'corner']
function viewport() {
  return { width: document.documentElement.clientWidth, height: window.innerHeight }
}

export function ResizeHandles({ panel, size, change }: Props) {
  const [height, setHeight] = useState(size.height)
  useEffect(() => {
    const node = panel.current
    if (!node) return
    const observer = new ResizeObserver(() => setHeight(node.offsetHeight))
    observer.observe(node)
    return () => observer.disconnect()
  }, [panel])
  const drag = useRef<Drag | null>(null)
  const [bounds, measure] = useState(viewport)
  useEffect(() => {
    function update() {
      measure(viewport())
    }
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  // A compact panel may be shorter than the saved size. A width-only drag preserves that sizing.
  const current = fit({ width: size.width, height }, bounds)
  return edges.map((edge) => {
    const vertical = edge === 'left'
    const start = vertical ? fit(size, bounds) : current
    const axis = vertical ? 'width' : 'height'
    const keys = vertical ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
    const corner = edge === 'corner'
    const max = fit({ width: Infinity, height: Infinity }, bounds)[axis]
    return (
      <div
        key={edge}
        className="cp-resizer"
        data-edge={edge}
        role={corner ? undefined : 'separator'}
        tabIndex={corner ? undefined : 0}
        aria-label={corner ? undefined : 'Panel ' + axis}
        aria-orientation={corner ? undefined : vertical ? 'vertical' : 'horizontal'}
        aria-valuenow={corner ? undefined : Math.round(current[axis])}
        aria-valuemin={corner ? undefined : Math.min(minimum[axis], max)}
        aria-valuemax={corner ? undefined : max}
        onKeyDown={(event) => {
          if (!keys.includes(event.key)) return
          event.preventDefault()
          const delta = event.key === keys[0] ? -16 : 16
          change(resize(start, edge, delta, delta, bounds), edge)
        }}
        onDoubleClick={() => change(initialSize)}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return
          event.preventDefault()
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = {
            x: event.clientX,
            y: event.clientY,
            pointer: event.pointerId,
            size: start,
          }
        }}
        onPointerMove={(event) => {
          const from = drag.current
          if (!from || event.pointerId !== from.pointer) return
          change(resize(from.size, edge, event.clientX - from.x, event.clientY - from.y, bounds), edge)
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
      />
    )
  })
}
