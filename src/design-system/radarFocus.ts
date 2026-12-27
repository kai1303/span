export type RadarState = { preview?: number; pinned?: number; keyboard?: boolean }
type Action =
  | { type: 'preview' | 'hover' | 'focus' | 'toggle' | 'move'; axis: number }
  | { type: 'leave' | 'blur' | 'clear' }

export function radarFocus(state: RadarState, action: Action): RadarState {
  switch (action.type) {
    case 'preview':
      return { pinned: state.pinned, preview: action.axis }
    case 'hover':
      if (state.pinned !== undefined) return state.keyboard ? { pinned: state.pinned } : state
      return { preview: action.axis }
    case 'focus':
      return state.pinned === undefined ? { preview: action.axis, keyboard: true } : state
    case 'toggle':
      return state.pinned === action.axis ? {} : { pinned: action.axis }
    case 'move':
      // Browsing with arrows never changes the open evidence until activation.
      return { ...state, preview: action.axis, keyboard: true }
    case 'blur':
      if (!state.keyboard) return state
      return state.pinned === undefined ? {} : { pinned: state.pinned }
    case 'leave':
      if (state.keyboard || state.preview === undefined) return state
      return state.pinned === undefined ? {} : { pinned: state.pinned }
    case 'clear':
      return {}
  }
}

export function nextAxis(key: string, index: number, count: number) {
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (index + 1) % count
    case 'ArrowLeft':
    case 'ArrowUp':
      return (index + count - 1) % count
    case 'Home':
      return 0
    case 'End':
      return count - 1
  }
}

export function nextSeries(key: string, current: string | undefined, visible: string[]) {
  if (!visible.length || (key !== 'ArrowDown' && key !== 'ArrowUp')) return
  const index = current === undefined ? -1 : visible.indexOf(current)
  const step = key === 'ArrowDown' ? 1 : -1
  if (index < 0) return step === 1 ? visible[0] : visible.at(-1)
  return visible[(index + step + visible.length) % visible.length]
}
