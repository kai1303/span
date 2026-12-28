import { GripVertical } from 'lucide-react'
import { motion } from 'motion/react'
import { useRef, useState, type ReactNode } from 'react'
import { useControlMotion } from './motion'
import { Notice, Tooltip } from './primitives'
import './reorder-list.css'

type Props<T> = {
  label: string
  items: T[]
  itemLabel: (item: T) => string
  itemKey?: (item: T, index: number) => string | number
  onMove?: (items: T[]) => void | Promise<void>
  disabled?: boolean
  children: (item: T, index: number, handle: ReactNode) => ReactNode
}

function scrollParent(list: HTMLElement) {
  for (let el = list.parentElement; el; el = el.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight) return el
  }
  return document.scrollingElement
}

// Keep the original rows mounted until drop so expanded editors keep their local state.
export function ReorderList<T>({ label, items, itemLabel, itemKey, onMove, disabled, children }: Props<T>) {
  const list = useRef<HTMLOListElement>(null)
  const drag = useRef<{ pointer: number; start: number; x: number; y: number } | null>(null)
  const [preview, show] = useState<{ from: number; to: number; y: number; name: string }>()
  const [error, report] = useState('')
  const [message, announce] = useState('')
  const { reduced, transition } = useControlMotion()
  const movable = onMove && items.length > 1

  function target(x: number, y: number) {
    const el = list.current!
    const bounds = el.getBoundingClientRect()
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return -1
    return Array.from(el.children).findIndex((row) => row.getBoundingClientRect().bottom > y)
  }
  function cancel() {
    drag.current = null
    show(undefined)
  }
  async function move(from: number, to: number, handle: HTMLButtonElement) {
    if (!onMove || disabled || from === to || to < 0 || to >= items.length) return
    report('')
    const next = items.slice()
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    try {
      await onMove(next)
      announce(itemLabel(items[from]) + ' moved to position ' + (to + 1) + ' of ' + items.length)
    } catch (error) {
      report(error instanceof Error ? error.message : 'Could not save the new order.')
    } finally {
      requestAnimationFrame(() => handle.focus())
    }
  }
  function start(from: number, pointer: number, start: number, x: number) {
    const name = itemLabel(items[from])
    const state = { pointer, start, x, y: start }
    drag.current = state
    const parent = scrollParent(list.current!)
    let dragging = false
    function track() {
      if (!list.current || drag.current !== state) return
      const { x, y } = state
      if (Math.abs(y - start) >= 4) {
        dragging = true
        const bounds = list.current.getBoundingClientRect()
        if (parent && x >= bounds.left && x <= bounds.right) {
          const viewport =
            parent === document.scrollingElement
              ? { top: 0, bottom: innerHeight }
              : parent.getBoundingClientRect()
          if (y < viewport.top + 36 && bounds.top < viewport.top) parent.scrollTop -= 8
          if (y > viewport.bottom - 36 && bounds.bottom > viewport.bottom) parent.scrollTop += 8
        }
        const to = target(x, y)
        const offset = y - list.current.parentElement!.getBoundingClientRect().top
        show((prev) => (prev?.to === to && prev.y === offset ? prev : { from, to, y: offset, name }))
      } else if (dragging) {
        dragging = false
        show(undefined)
      }
      requestAnimationFrame(track)
    }
    requestAnimationFrame(track)
  }

  return (
    <div className="ds-reorder">
      {error && <Notice role="alert">{error}</Notice>}
      <ol aria-label={label} ref={list}>
        {items.map((item, i) => {
          const name = itemLabel(item)
          const handle = movable && (
            <Tooltip
              className="ds-reorder-grip"
              hint="Drag to reorder or use ↑ and ↓"
              aria-label={'Reorder ' + name}
              aria-description={
                'Position ' + (i + 1) + ' of ' + items.length + '. Use up or down arrow to move.'
              }
              disabled={disabled}
              onPointerDown={(e) => {
                if (!e.isPrimary || e.button !== 0 || drag.current) return
                e.currentTarget.setPointerCapture(e.pointerId)
                start(i, e.pointerId, e.clientY, e.clientX)
              }}
              onPointerMove={(e) => {
                if (drag.current?.pointer === e.pointerId) {
                  drag.current.x = e.clientX
                  drag.current.y = e.clientY
                }
              }}
              onPointerUp={(e) => {
                if (drag.current?.pointer !== e.pointerId) return
                const moved = Math.abs(e.clientY - drag.current.start) >= 4
                cancel()
                if (moved) void move(i, target(e.clientX, e.clientY), e.currentTarget)
              }}
              onLostPointerCapture={cancel}
              onPointerCancel={cancel}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && drag.current) {
                  e.preventDefault()
                  e.stopPropagation()
                  cancel()
                }
                if (!drag.current && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                  e.preventDefault()
                  void move(i, i + (e.key === 'ArrowUp' ? -1 : 1), e.currentTarget)
                }
              }}
            >
              <GripVertical aria-hidden />
            </Tooltip>
          )
          return (
            <motion.li
              key={itemKey?.(item, i) ?? name}
              layout={movable && !reduced ? 'position' : false}
              layoutDependency={i}
              transition={transition}
              data-dragging={preview?.from === i || undefined}
              data-drop={
                preview?.to === i && preview.from !== i ? (i < preview.from ? 'before' : 'after') : undefined
              }
            >
              {children(item, i, handle)}
            </motion.li>
          )
        })}
      </ol>
      {preview && preview.to >= 0 && (
        <span aria-hidden className="ds-reorder-preview" style={{ top: preview.y }}>
          {preview.name}
        </span>
      )}
      <span role="status" className="ds-reorder-status">
        {message}
      </span>
    </div>
  )
}
