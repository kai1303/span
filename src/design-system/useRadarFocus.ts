import { useReducer, type KeyboardEvent } from 'react'
import { nextAxis, radarFocus } from './radarFocus'

export function useRadarFocus(count: number, previewWhilePinned = false) {
  const [state, send] = useReducer(radarFocus, {})
  const active = state.preview ?? state.pinned
  const clear = () => send({ type: 'clear' })
  const toggle = (axis: number) => send({ type: 'toggle', axis })
  function escape(e: KeyboardEvent) {
    if (e.key !== 'Escape' || active === undefined || e.defaultPrevented) return
    e.stopPropagation()
    e.preventDefault()
    clear()
  }
  function navigate(e: KeyboardEvent, row?: number, initial = 0) {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    if (e.key === 'Escape') return escape(e)
    if (row === undefined && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      if (!e.repeat) toggle(active ?? initial)
      return
    }
    const next = nextAxis(e.key, row ?? active ?? initial, count)
    if (next === undefined) return
    e.preventDefault()
    e.stopPropagation()
    if (row !== undefined) {
      const rows = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button[data-axis]')
      rows?.[next]?.focus({ preventScroll: true })
      rows?.[next]?.scrollIntoView({ block: 'nearest' })
    }
    send({ type: 'move', axis: next })
  }
  function pointer(axis: number) {
    return {
      // Layout changes also fire pointerenter under a stationary cursor.
      onPointerMove: () => {
        if (state.keyboard || active !== axis) send({ type: previewWhilePinned ? 'preview' : 'hover', axis })
      },
      onPointerLeave: () => send({ type: 'leave' }),
      onPointerCancel: () => send({ type: 'leave' }),
      onClick: () => toggle(axis),
    }
  }
  function focus(axis?: number, initial = 0) {
    return {
      onFocus: (e: React.FocusEvent) => {
        if (e.currentTarget.matches(':focus-visible')) {
          send({ type: previewWhilePinned ? 'move' : 'focus', axis: axis ?? state.pinned ?? initial })
        }
      },
      onBlur: () => send({ type: 'blur' }),
      onKeyDown: (e: KeyboardEvent) => navigate(e, axis, initial),
    }
  }
  return {
    active,
    pinned: state.pinned,
    clear,
    escape,
    pointer,
    focus,
    start: () => send({ type: 'focus', axis: 0 }),
  }
}

export type RadarFocus = ReturnType<typeof useRadarFocus>
