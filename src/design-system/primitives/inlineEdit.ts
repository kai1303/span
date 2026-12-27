import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

type EditKey = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'isComposing'>

export function isSaveShortcut(event: EditKey) {
  return !event.isComposing && event.key === 'Enter' && (event.metaKey || event.ctrlKey)
}

export function finishesEdit(event: EditKey, singleLine = false) {
  if (event.isComposing) return false
  return event.key === 'Escape' || (singleLine && event.key === 'Enter') || isSaveShortcut(event)
}

// Capture before rich text inserts a paragraph. Nested menus and suggestions own Enter.
export function captureSave(event: ReactKeyboardEvent, submit: () => void) {
  if (event.defaultPrevented || !isSaveShortcut(event.nativeEvent)) return
  if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target)) return
  if (event.target.closest('[aria-activedescendant], [popover]')) return
  event.preventDefault()
  event.stopPropagation()
  if (!event.repeat) submit()
}
