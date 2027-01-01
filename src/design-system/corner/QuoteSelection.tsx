import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Quote } from 'lucide-react'
import { Button } from '../primitives'

type Selection = { text: string; x: number; y: number }

// A manual popover can sit above both the reader and the floating chat.
// Clicking the action only attaches text. The user still chooses when to send.
export function QuoteSelection({ choose }: { choose: (text: string) => void }) {
  const [selection, show] = useState<Selection>()
  const bubble = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (selection && !bubble.current?.matches(':popover-open')) bubble.current?.showPopover()
  }, [selection])
  useEffect(() => {
    const hide = () => show(undefined)
    function inspect() {
      const selected = document.getSelection()
      if (!selected?.rangeCount || selected.isCollapsed) return hide()
      const range = selected.getRangeAt(0)
      const node = range.commonAncestorContainer
      const parent = node instanceof Element ? node : node.parentElement
      if (!parent?.closest('[data-agent-quote], .cp-log .ar-markdown')) return hide()
      const text = selected.toString().trim()
      if (!text) return hide()
      const rect = range.getBoundingClientRect()
      show({
        text,
        x: Math.max(79, Math.min(innerWidth - 79, rect.left + rect.width / 2)),
        y: rect.top > 48 ? rect.top - 40 : Math.min(innerHeight - 40, rect.bottom + 8),
      })
    }
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') hide()
    }
    document.addEventListener('selectionchange', inspect)
    document.addEventListener('keydown', key)
    document.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      document.removeEventListener('selectionchange', inspect)
      document.removeEventListener('keydown', key)
      document.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [])
  if (!selection) return null
  const long = Array.from(selection.text).length > 4000
  return (
    <div
      ref={bubble}
      popover="manual"
      className="cp-quote-action"
      style={{ left: selection.x, top: selection.y }}
    >
      <Button
        variant="quiet"
        onMouseDown={(e) => e.preventDefault()}
        disabled={long}
        onClick={() => {
          choose(selection.text)
          document.getSelection()?.removeAllRanges()
          show(undefined)
        }}
      >
        <Quote />
        {long ? 'Select less text' : 'Quote in chat'}
      </Button>
    </div>
  )
}
