import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { animate, useReducedMotion } from 'motion/react'
import { home, rotate, zoomAt, type Size, type Camera } from './camera'

type Drag = { id: number; start: Camera; x: number; y: number }
export function useCamera(enabled: boolean) {
  const stage = useRef<HTMLDivElement>(null)
  const [size, resize] = useState<Size>({ width: 600, height: 260 })
  const [pose, set] = useState(home)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<Drag>(undefined)
  const moved = useRef(false)
  const reduced = useReducedMotion()
  const animation = useRef<{ stop: () => void }>(undefined)
  useLayoutEffect(() => {
    const node = stage.current!
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      // Retain the last usable projection while the 2D renderer owns this slot.
      if (width && height) resize({ width, height })
    })
    observer.observe(node)
    return () => {
      observer.disconnect()
      animation.current?.stop()
    }
  }, [])
  function zoom(factor: number, x = 0, y = 0) {
    animation.current?.stop()
    set((p) => zoomAt(p, factor, { x, y }, size))
  }
  useEffect(() => {
    const node = stage.current!
    function wheel(e: WheelEvent) {
      if (!enabled || e.ctrlKey || e.metaKey || !e.deltaY || drag.current) return
      if ((pose.zoom <= 1 && e.deltaY > 0) || (pose.zoom >= 3.5 && e.deltaY < 0)) return
      e.preventDefault()
      const box = node.getBoundingClientRect()
      const delta = e.deltaY * (e.deltaMode ? 16 : 1)
      zoom(
        Math.exp(-Math.sign(delta) * Math.min(0.35, Math.abs(delta) * 0.0025)),
        e.clientX - box.left - box.width / 2,
        e.clientY - box.top - box.height / 2,
      )
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }, [enabled, size, pose.zoom])
  function reset() {
    animation.current?.stop()
    if (reduced || pose === home) {
      set(home)
      return
    }
    const turn = Math.atan2(Math.sin(pose.yaw - home.yaw), Math.cos(pose.yaw - home.yaw))
    animation.current = animate(1, 0, {
      duration: 0.32,
      ease: 'easeOut',
      onUpdate: (t) =>
        set({
          yaw: home.yaw + turn * t,
          tilt: home.tilt + (pose.tilt - home.tilt) * t,
          zoom: 1 + (pose.zoom - 1) * t,
          x: pose.x * t,
          y: pose.y * t,
        }),
      onComplete: () => set(home),
    })
  }
  function start(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0) return
    moved.current = false
    if (!enabled) return
    animation.current?.stop()
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, start: pose }
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    if (!e.buttons) {
      end(e)
      return
    }
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y
    if (!moved.current && Math.hypot(dx, dy) < 5) return
    if (!moved.current) {
      e.currentTarget.setPointerCapture(d.id)
      moved.current = true
      setDragging(true)
    }
    set(rotate(d.start, dx, dy))
  }
  function end(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== e.pointerId) return
    drag.current = undefined
    setDragging(false)
  }
  return {
    stage,
    size,
    pose,
    zoom,
    reset,
    dragging,
    moved,
    gestures: {
      onPointerDown: start,
      onPointerMove: move,
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: end,
    },
  }
}
