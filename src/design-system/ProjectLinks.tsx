import { TwoToneIcon } from './TwoToneIcon'
import { recordGlyphs } from './workspaceGlyphs'
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence } from 'motion/react'
import { Plus, ArrowUpRight } from 'lucide-react'
import { Button, MotionButton, Dropdown, ProgressBar } from './primitives'
import { Layer } from './primitives/Popover'
import { HealthIndicator } from './HealthIndicator'
import { useControlMotion } from './motion'
import './project-tracking.css'

export function ProjectHoverCard({
  children,
  title,
  health,
  color,
  lead,
  date,
  complete,
  total,
}: {
  children: ReactNode
  title: string
  health: string
  color: string
  lead: string
  date: string
  complete: number
  total: number
}) {
  const [show, set] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  const id = useId()
  const timer = useRef<number>(undefined)
  // Place the preview outside the row so its content doesn't change the button name.
  const [host, setHost] = useState<Element>()
  const open = useCallback(() => {
    setHost(ref.current?.closest('dialog, .dm') ?? document.body)
    set(true)
  }, [])
  const hide = useCallback(() => {
    clearTimeout(timer.current)
    set(false)
  }, [])
  useEffect(() => {
    const button = ref.current?.closest('button')
    // The layer watches outside focus on the document. Open after that capture phase.
    function focus() {
      if (button?.matches(':focus-visible')) open()
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && show) {
        e.preventDefault()
        e.stopPropagation()
        hide()
      }
    }
    const previous = button?.getAttribute('aria-describedby')
    if (show && button) button.setAttribute('aria-describedby', [previous, id].filter(Boolean).join(' '))
    button?.addEventListener('focusin', focus)
    button?.addEventListener('blur', hide)
    if (show) document.addEventListener('keydown', key, true)
    return () => {
      clearTimeout(timer.current)
      if (show && button) {
        if (previous) button.setAttribute('aria-describedby', previous)
        else button.removeAttribute('aria-describedby')
      }
      button?.removeEventListener('focusin', focus)
      button?.removeEventListener('blur', hide)
      document.removeEventListener('keydown', key, true)
    }
  }, [hide, id, open, show])
  return (
    <span
      ref={ref}
      className="vx-hover"
      onPointerEnter={(e) => {
        if (e.pointerType !== 'touch') timer.current = window.setTimeout(open, 350)
      }}
      onPointerLeave={() => {
        clearTimeout(timer.current)
        if (!ref.current?.closest('button')?.matches(':focus-visible')) hide()
      }}
      onPointerDown={hide}
    >
      {children}
      {host &&
        createPortal(
          <AnimatePresence>
            {show && (
              <Layer
                anchor={ref}
                tooltip
                id={id}
                label={title}
                placement="tooltip"
                close={hide}
                className="vx-preview"
              >
                <span className="line">
                  <TwoToneIcon {...recordGlyphs.project} size={15} />
                  <strong className="clip">{title}</strong>
                </span>
                <span className="line">
                  <HealthIndicator label={health} color={color} />
                  <small className="end clip">{lead}</small>
                </span>
                <ProgressBar
                  label="Project progress"
                  value={total ? Math.round((complete * 100) / total) : 0}
                />
                <span className="line">
                  <small>
                    {complete} of {total} tasks
                  </small>
                  <small className="end">{date || 'No target'}</small>
                </span>
              </Layer>
            )}
          </AnimatePresence>,
          host,
        )}
    </span>
  )
}

type Resource = { id: string; title: string; kind: 'link' | 'document'; subtitle?: string }
export function ResourceList({
  items,
  open,
  add,
}: {
  items: Resource[]
  open: (id: string) => void
  add: (kind: Resource['kind']) => void
}) {
  const { interactive } = useControlMotion()
  return (
    <div className="vx-resources">
      <div className="line vx-cap">
        Resources <small>{items.length}</small>
        <Dropdown
          label="Add resource"
          trigger={<Plus />}
          className="quiet end"
          options={[
            {
              label: 'Document',
              value: 'document',
              icon: <TwoToneIcon {...recordGlyphs.document} size={16} />,
            },
            { label: 'Link', value: 'link', icon: <TwoToneIcon {...recordGlyphs.link} size={16} /> },
          ]}
          onSelect={add}
        />
      </div>
      {items.map((item) => (
        <MotionButton
          {...interactive}
          key={item.id}
          className="line vx-resource"
          onClick={() => open(item.id)}
        >
          <TwoToneIcon {...recordGlyphs[item.kind]} size={15} />
          <span className="clip">{item.title}</span>
          <small className="clip end">{item.subtitle ?? item.kind}</small>
          <ArrowUpRight />
        </MotionButton>
      ))}
      {!items.length && (
        <Button variant="quiet" onClick={() => add('document')}>
          Add a document
        </Button>
      )}
    </div>
  )
}
