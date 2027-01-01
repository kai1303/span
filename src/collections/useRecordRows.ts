import { createContext, useContext, type MouseEvent, type KeyboardEvent } from 'react'
import { PreviewedRecord } from '../recordPreview'
import type { RecordItem } from '../workspace'

export type Preview = (item: RecordItem, review?: () => void, pressedAt?: number) => void
export type HoverTarget = { row: HTMLElement; review?: () => void }
export type MenuTarget = { item: RecordItem; trigger: HTMLElement; x: number; y: number; review?: () => void }
type Events = {
  selected: Set<string>
  hover: (element: HoverTarget | null) => void
  select: (element: HTMLElement, range: boolean) => void
  menu: (target: MenuTarget) => void
  preview: Preview
  open: (item: RecordItem) => void
  clear: () => void
}

export const RowEvents = createContext<Events | null>(null)
const controls = 'button, input, label, select, a, textarea, [contenteditable], [role=button], [popover]'

function primary(e: MouseEvent | KeyboardEvent) {
  const control = (e.target as Element).closest(controls)
  return !control || control === e.currentTarget || control.hasAttribute('data-row-title')
}

export function rowTrigger(row: HTMLElement) {
  return row.querySelector<HTMLElement>('[data-row-title]') ?? row
}

export function useRecordRows() {
  const events = useContext(RowEvents)
  const previewId = useContext(PreviewedRecord)
  if (!events) return () => ({})
  return (item: RecordItem, inspect?: (button: HTMLButtonElement) => void) => {
    const review = (trigger: HTMLElement) =>
      inspect && trigger instanceof HTMLButtonElement ? () => inspect(trigger) : undefined
    const selected = events.selected.has(item.id)
    const previewed = item.id === previewId
    const menu = (row: HTMLElement, x?: number, y?: number) => {
      const trigger = rowTrigger(row)
      const box = trigger.getBoundingClientRect()
      events.menu({ item, trigger, review: review(trigger), x: x ?? box.left + 12, y: y ?? box.bottom })
    }
    return {
      'data-record-row': item.id,
      'data-previewed': previewed || undefined,
      'data-picked': selected || undefined,
      'aria-description': previewed
        ? selected
          ? 'Selected, open in preview'
          : 'Open in preview'
        : selected
          ? 'Selected'
          : undefined,
      'aria-keyshortcuts': 'Space Shift+F10 Shift+Enter',
      onPointerMove(e: MouseEvent<HTMLElement>) {
        const row = e.currentTarget
        events.hover(primary(e) ? { row, review: review(rowTrigger(row)) } : null)
      },
      onPointerLeave() {
        events.hover(null)
      },
      onContextMenu(e: MouseEvent<HTMLElement>) {
        if (!primary(e)) return
        e.preventDefault()
        menu(e.currentTarget, e.clientX, e.clientY)
      },
      onClickCapture(e: MouseEvent<HTMLElement>) {
        if (!primary(e)) return
        const trigger = rowTrigger(e.currentTarget)
        trigger.focus({ preventScroll: true })
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          e.preventDefault()
          e.stopPropagation()
          events.select(e.currentTarget, e.shiftKey)
        } else {
          events.clear()
          if (inspect) {
            // Keep the domain's review action available in click previews as well as Space previews.
            e.preventDefault()
            e.stopPropagation()
            events.preview(item, review(trigger))
          } else if (trigger !== e.currentTarget && !trigger.contains(e.target as Node)) trigger.click()
        }
      },
      onKeyDown(e: KeyboardEvent<HTMLElement>) {
        if (!primary(e) || e.nativeEvent.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) menu(e.currentTarget)
        else if (e.shiftKey && e.key === 'Enter') events.select(e.currentTarget, true)
        else if (e.key === 'Enter') {
          if (!e.repeat) {
            events.clear()
            events.open(item)
          }
        } else if (e.key === ' ' && !e.shiftKey) {
          if (!e.repeat) events.preview(item, review(rowTrigger(e.currentTarget)), e.timeStamp)
        } else return
        e.preventDefault()
        e.stopPropagation()
      },
    }
  }
}
