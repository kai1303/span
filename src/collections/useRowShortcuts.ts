import { useEffect, useRef, type RefObject } from 'react'
import type { RecordItem } from '../workspace'
import { rowTrigger, type HoverTarget, type Preview } from './useRecordRows'

type Props = {
  hovered: RefObject<HoverTarget | null>
  items: RecordItem[]
  open: (item: RecordItem) => void
  preview: Preview
  clear: () => void
  menuOpen: boolean
  hasSelection: boolean
}

export function useRowShortcuts({ hovered, items, open, preview, clear, menuOpen, hasSelection }: Props) {
  const pointerMoved = useRef(false)
  useEffect(() => {
    if (menuOpen) return
    // A restored focus can still be on the last preview or a sidebar link.
    function move() {
      pointerMoved.current = true
    }
    function focus() {
      pointerMoved.current = false
    }
    function keyboard(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
      if (document.querySelector('dialog:modal, :popover-open:not([role=tooltip], [aria-modal=false])'))
        return
      if (
        (e.target as Element).closest?.('input, textarea, select, [contenteditable], [role=menu], [popover]')
      )
        return
      if (e.key === 'Escape' && hasSelection && !document.querySelector('dialog[open]')) {
        if (!document.querySelector('.cr-selection')?.getClientRects().length) return
        e.stopPropagation()
        e.preventDefault()
        clear()
        return
      }
      if ((e.key !== ' ' && e.key !== 'Enter') || e.shiftKey) return
      const target = e.target instanceof Element ? e.target : null
      const focused = target?.closest<HTMLElement>('[data-record-link]')
      if (e.key === 'Enter') {
        const item = focused && items.find((r) => r.id === focused.dataset.recordLink)
        if (!item) return
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) open(item)
        return
      }
      if (e.repeat) return
      const row = hovered.current?.row
      const usePointer =
        pointerMoved.current || !target?.closest('button, a, [role=button], [data-record-row]')
      const link = usePointer ? document.querySelector<HTMLElement>('[data-record-link]:hover') : null
      const overRow = usePointer && row?.matches(':hover') && row.getClientRects().length
      const source = link ?? (overRow ? row : focused)
      if (!source || source.matches(':disabled')) return
      const id = source.dataset.recordLink ?? source.dataset.recordRow
      const item = items.find((r) => r.id === id)
      if (!item) return
      e.preventDefault()
      e.stopPropagation()
      rowTrigger(source).focus({ preventScroll: true })
      preview(item, source === row ? hovered.current?.review : undefined, e.timeStamp)
    }
    function outside(e: Event) {
      if (!hasSelection || document.querySelector('dialog:modal')) return
      if ((e.target as Element).closest?.('dialog, [data-record-row], .cr-selection, [popover]')) return
      clear()
    }
    document.addEventListener('pointermove', move, true)
    document.addEventListener('focusin', focus, true)
    document.addEventListener('click', outside, true)
    document.addEventListener('input', outside, true)
    document.addEventListener('keydown', keyboard, true)
    return () => {
      document.removeEventListener('pointermove', move, true)
      document.removeEventListener('focusin', focus, true)
      document.removeEventListener('click', outside, true)
      document.removeEventListener('input', outside, true)
      document.removeEventListener('keydown', keyboard, true)
    }
  }, [menuOpen, items, hasSelection, clear, open, preview, hovered])
}
