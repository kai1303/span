import { useLayoutEffect, useRef, useState, type HTMLAttributes } from 'react'
import { moveDay } from './dates'
import { swipeWeek, weekWheel, weekWindow } from './calendarLayout'

export function useWeekNavigation(day: string, pick: (day: string) => void) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(900)
  const [direction, setDirection] = useState(0)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const wheel = useRef(weekWheel())
  const suppressClick = useRef(false)
  const turn = (step: number) => {
    setDirection(step)
    pick(moveDay(day, step * 7))
  }
  useLayoutEffect(() => {
    const root = ref.current!
    const update = () => resize(root.clientWidth)
    const observer = new ResizeObserver(update)
    update()
    observer.observe(root)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const root = ref.current!
    function scroll(event: WheelEvent) {
      if (event.ctrlKey || event.metaKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY) * 1.5) return
      event.preventDefault()
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? root.clientWidth : 1
      const step = wheel.current(event.deltaX * unit, event.timeStamp)
      if (step) turn(step)
    }
    root.addEventListener('wheel', scroll, { passive: false })
    return () => root.removeEventListener('wheel', scroll)
  }, [day, pick])

  const gestures: HTMLAttributes<HTMLDivElement> = {
    onPointerDown(e) {
      suppressClick.current = false
      drag.current = e.isPrimary && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null
    },
    onPointerMove(e) {
      const from = drag.current
      if (!from || from.id !== e.pointerId) return
      const x = Math.abs(e.clientX - from.x)
      const y = Math.abs(e.clientY - from.y)
      if (Math.max(x, y) < 9 || suppressClick.current) return
      if (y >= x) {
        drag.current = null
        return
      }
      suppressClick.current = true
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerUp(e) {
      const from = drag.current
      drag.current = null
      if (!from || from.id !== e.pointerId) return
      const step = swipeWeek(e.clientX - from.x, e.clientY - from.y)
      if (step) {
        suppressClick.current = true
        turn(step)
      }
    },
    onPointerLeave(e) {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) drag.current = null
    },
    onPointerCancel() {
      drag.current = null
    },
    onClickCapture(e) {
      if (suppressClick.current && e.detail) {
        e.preventDefault()
        e.stopPropagation()
      }
    },
    onKeyDown(e) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      e.currentTarget.focus({ preventScroll: true })
      turn(e.key === 'ArrowLeft' ? -1 : 1)
    },
  }
  return { ...weekWindow(day, width), ref, gestures, turn, direction }
}
