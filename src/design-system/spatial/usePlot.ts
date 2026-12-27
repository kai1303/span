import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { home } from '../home/scene/camera'
import { useCamera } from '../home/scene/useCamera'
import type { Projection } from '../home/isometric'
import type { Plot } from './model'

export function usePlot(plot: Plot, initial: Projection) {
  const root = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState(initial)
  const [id, choose] = useState('')
  const [hot, highlight] = useState('')
  const index = plot.items.findIndex((i) => i.id === id)
  const selected = plot.items[index]
  useEffect(() => {
    if (id && index === -1) choose('')
  }, [id, index])
  const camera = useCamera(mode === '3D' && !selected)
  const active = camera.dragging ? undefined : plot.items.find((item) => item.id === hot)
  const pick = (next: string) => {
    highlight('')
    choose(next === id ? '' : next)
    if (next === id) camera.reset()
  }
  const reset = () => {
    highlight('')
    choose('')
    camera.reset()
  }
  const change = (v: Projection) => {
    reset()
    setMode(v)
  }
  const dismiss = useEffectEvent((e: PointerEvent | KeyboardEvent) => {
    if (!selected && camera.pose === home) return
    if (e instanceof KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.preventDefault()
    } else if (root.current?.contains(e.target as Node)) return
    reset()
  })
  useEffect(() => {
    const handle = (e: PointerEvent | KeyboardEvent) => dismiss(e)
    document.addEventListener('pointerdown', handle)
    document.addEventListener('keydown', handle, true)
    return () => {
      document.removeEventListener('pointerdown', handle)
      document.removeEventListener('keydown', handle, true)
    }
  }, [])
  const detail = selected && {
    name: 'item',
    prev: index ? () => pick(plot.items[index - 1].id) : undefined,
    next: index + 1 < plot.items.length ? () => pick(plot.items[index + 1].id) : undefined,
  }
  return { root, camera, active, selected, highlight, pick, detail, mode, change, reset }
}
