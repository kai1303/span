import { useRef, useState, useEffect } from 'react'
import { fit, initialSize, minimum, resize, type Edge, type Size } from './size'

type Props = { size: Size; change: (value: Size) => void }
type Drag = { x: number; y: number; pointer: number; size: Size }
const edges: Edge[] = ['top', 'left', 'corner']
function viewport() {
  return { width: document.documentElement.clientWidth, height: window.innerHeight }
}

export function ResizeHandles({ size, change }: Props) {
  const drag = useRef<Drag | null>(null)
  const [bounds, measure] = useState(viewport)
  useEffect(() => {
    function update() {
      measure(viewport())
    }
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  const current = fit(size, bounds)
  return edges.map((edge) => {
    const vertical = edge === 'left'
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
          change(resize(current, edge, delta, delta, bounds))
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
            size: current,
          }
        }}
        onPointerMove={(event) => {
          const from = drag.current
          if (!from || event.pointerId !== from.pointer) return
          change(resize(from.size, edge, event.clientX - from.x, event.clientY - from.y, bounds))
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
      />
    )
  })
}
