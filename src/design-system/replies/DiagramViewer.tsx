import { useLayoutEffect, useRef, useState } from 'react'
import { Minus, Plus, Scan } from 'lucide-react'
import { Modal, Tooltip } from '../primitives'

const levels = [1, 1.25, 1.5, 2, 3, 4, 6, 8]

type Props = { image: string; origin: HTMLButtonElement; onClose: () => void }

export function DiagramViewer({ image, origin, onClose }: Props) {
  const viewport = useRef<HTMLDivElement>(null)
  const center = useRef({ x: 0.5, y: 0.5 })
  const drag = useRef({ x: 0, y: 0 })
  const [step, setStep] = useState(0)
  const [ratio, setRatio] = useState(1)
  const zoom = levels[step]

  // Preserve the point under the center while changing the image's scrollable size.
  function change(next: number) {
    const el = viewport.current!
    center.current = {
      x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
    }
    setStep(Math.max(0, Math.min(levels.length - 1, next)))
  }
  useLayoutEffect(() => {
    const el = viewport.current!
    el.scrollLeft = center.current.x * el.scrollWidth - el.clientWidth / 2
    el.scrollTop = center.current.y * el.scrollHeight - el.clientHeight / 2
  }, [zoom])

  return (
    <Modal
      title="Diagram"
      size="viewer"
      origin={origin}
      onClose={onClose}
      headerAction={
        <div className="line ar-diagram-tools">
          <Tooltip
            variant="quiet"
            hint="Zoom out"
            aria-label="Zoom out"
            disabled={!step}
            onClick={() => change(step - 1)}
          >
            <Minus />
          </Tooltip>
          <output aria-label="Diagram zoom">{zoom * 100}%</output>
          <Tooltip
            variant="quiet"
            hint="Zoom in"
            aria-label="Zoom in"
            disabled={step === levels.length - 1}
            onClick={() => change(step + 1)}
          >
            <Plus />
          </Tooltip>
          <Tooltip variant="quiet" hint="Fit to window" aria-label="Fit to window" onClick={() => change(0)}>
            <Scan />
          </Tooltip>
        </div>
      }
    >
      <div
        ref={viewport}
        className="ar-diagram-viewport"
        data-zoomed={step > 0 || undefined}
        role="region"
        aria-label="Diagram viewport"
        tabIndex={0}
        data-initial
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey || event.altKey) return
          if (!['+', '=', '-', '0'].includes(event.key)) return
          event.preventDefault()
          change(event.key === '0' ? 0 : step + (event.key === '-' ? -1 : 1))
        }}
        onPointerDown={(event) => {
          if (!step || event.pointerType === 'touch' || event.button !== 0) return
          const el = event.currentTarget
          el.setPointerCapture(event.pointerId)
          drag.current = { x: el.scrollLeft + event.clientX, y: el.scrollTop + event.clientY }
        }}
        onPointerMove={(event) => {
          const el = event.currentTarget
          if (event.pointerType === 'touch' || !el.hasPointerCapture(event.pointerId)) return
          el.scrollLeft = drag.current.x - event.clientX
          el.scrollTop = drag.current.y - event.clientY
        }}
      >
        <img
          src={image}
          alt="Mermaid diagram"
          draggable={false}
          onLoad={({ currentTarget }) => setRatio(currentTarget.naturalWidth / currentTarget.naturalHeight)}
          style={{ width: `min(${zoom * 100}cqw, ${zoom * ratio * 100}cqh)` }}
        />
      </div>
    </Modal>
  )
}
