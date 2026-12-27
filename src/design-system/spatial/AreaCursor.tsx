import { useEffect, useState, type RefObject } from 'react'
import type { Drawing } from './project'
import './area.css'

type Props = { drawing: Drawing; stage: RefObject<HTMLDivElement | null>; width: number }

export function AreaCursor({ drawing, stage, width }: Props) {
  const [time, select] = useState<number>()
  const { shapes } = drawing
  useEffect(() => {
    const node = stage.current
    if (!node) return
    const points = shapes.flatMap((s) => s.readings ?? [])
    const clear = () => select(undefined)
    function move(e: PointerEvent) {
      if (e.buttons || e.pointerType === 'touch') return clear()
      const x = e.clientX - node!.getBoundingClientRect().left
      let nearest = Infinity
      let next: number | undefined
      for (const p of points) {
        const distance = Math.abs(p.x - x)
        if (distance < nearest) {
          nearest = distance
          next = p.time
        }
      }
      select(next)
    }
    node.addEventListener('pointermove', move)
    node.addEventListener('pointerleave', clear)
    node.addEventListener('pointerdown', clear)
    return () => {
      node.removeEventListener('pointermove', move)
      node.removeEventListener('pointerleave', clear)
      node.removeEventListener('pointerdown', clear)
    }
  }, [shapes, stage])
  if (time === undefined) return null
  const entries = shapes.map((s) => ({ item: s.item, point: s.readings?.find((p) => p.time === time) }))
  const current = entries.find((e) => e.point)?.point
  if (!current || current.x < 0 || current.x > width) return null
  const right = current.x > width / 2
  return (
    <div className="sp-cursor">
      <div className="sp-guide" style={{ left: current.x }} />
      {entries.map(
        ({ item, point }) =>
          point && <i key={item.id} style={{ left: point.x, top: point.y, background: item.color }} />,
      )}
      <div
        role="tooltip"
        className="sp-tip sp-comparison"
        style={{ [right ? 'right' : 'left']: (right ? width - current.x : current.x) + 10 }}
      >
        <small>{current.date}</small>
        {entries.map(({ item, point }) => (
          <div className="line" key={item.id}>
            <i style={{ background: item.color }} />
            <span className="clip">{item.label}</span>
            <span className="end">{point?.value ?? '—'}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
