import {
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Maximize2, Minimize2, Minus, Upload, X } from 'lucide-react'
import { Tooltip } from '../primitives'
import { useControlMotion } from '../motion'
import { ResizeHandles } from './ResizeHandles'
import { fileDropHandlers } from './attachments'
import { initialSize, minimum } from './size'
import './corner.css'

export type CornerMode = 'closed' | 'minimized' | 'open' | 'full'
export type CornerPopoverProps = {
  title: string
  heading?: ReactNode
  noun?: string
  trigger: ReactNode
  triggerStatus?: string
  mode: CornerMode
  dismissOnOutsideClick?: boolean
  onChange: (mode: CornerMode) => void
  onFiles?: (files: FileList) => void
  trailing?: ReactNode
  children: ReactNode
}

export function CornerPopover({
  title,
  heading,
  noun = 'panel',
  trigger,
  triggerStatus,
  mode,
  dismissOnOutsideClick,
  onChange,
  onFiles,
  trailing,
  children,
}: CornerPopoverProps) {
  const id = useId()
  const launcher = useRef<HTMLButtonElement>(null)
  const ref = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const [size, setSize] = useState(initialSize)
  const [autoHeight, setAutoHeight] = useState(true)
  const { interactive, transition, reduced } = useControlMotion()
  const full = mode === 'full'
  const open = mode === 'open' || full
  const resizeLabel = full ? 'Restore panel' : 'Open full page'

  const dimensions = {
    '--cp-width': size.width + 'px',
    '--cp-height': size.height + 'px',
    '--cp-min-height': minimum.height + 'px',
  } as CSSProperties

  const lift = reduced ? {} : { y: -1, scale: 1.04 }
  const collapsed = { opacity: 0, y: full ? 0 : 10, scale: full ? 0.985 : 0.94 }

  const dismiss = useEffectEvent((event: MouseEvent) => {
    const target = event.target
    if (!(target instanceof Element) || ref.current?.contains(target)) return
    if (target.closest('.cp-dock, .cp-quote-action, dialog[open]')) return
    onChange('minimized')
  })
  useLayoutEffect(() => {
    if (!dismissOnOutsideClick || mode !== 'open') return
    // Capture before graph controls handle the same click, including a switch to another session.
    document.addEventListener('click', dismiss, true)
    return () => document.removeEventListener('click', dismiss, true)
  }, [dismissOnOutsideClick, mode])

  // Let AnimatePresence remove the native popover after the exit finishes.
  // Return focus immediately and ignore input while the panel is leaving.
  useLayoutEffect(() => {
    if (!open) {
      setDragging(false)
      return
    }
    const panel = ref.current!
    panel.inert = false
    if (!panel.matches(':popover-open')) panel.showPopover()
    const first = panel.querySelector<HTMLElement>('[data-initial]') ?? panel
    first.focus({ preventScroll: true })
    return () => {
      const restore = !dismissOnOutsideClick || panel.contains(document.activeElement)
      panel.inert = true
      if (restore) launcher.current?.focus({ preventScroll: true })
    }
  }, [open, dismissOnOutsideClick])

  return (
    <>
      <div className="line cp-dock">
        <Tooltip
          whileHover={lift}
          whileFocus={lift}
          whileTap={reduced ? interactive.whileTap : { y: 0, scale: 0.96 }}
          transition={transition}
          ref={launcher}
          variant="quiet"
          hint={triggerStatus}
          aria-describedby={triggerStatus ? id + '-status' : undefined}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => onChange(open ? 'minimized' : 'open')}
        >
          {trigger}
        </Tooltip>
        {trailing}
        <span id={id + '-status'} className="cp-trigger-status" role="status">
          {triggerStatus}
        </span>
      </div>
      <AnimatePresence>
        {open && (
          <motion.div
            key={id}
            popover="manual"
            ref={ref}
            id={id}
            className="cp-window"
            role="dialog"
            aria-modal="false"
            tabIndex={-1}
            aria-label={title}
            data-full={full}
            data-auto-height={autoHeight || undefined}
            style={dimensions}
            initial={reduced ? false : collapsed}
            animate={{ opacity: 1, y: 0, scale: 1, '--cp-expand': full ? 1 : 0 }}
            exit={reduced ? { opacity: 0 } : { ...collapsed, transition: { duration: 0.14, ease: 'easeIn' } }}
            transition={
              reduced
                ? transition
                : {
                    default: { duration: 0.2, ease: [0.2, 0.8, 0.2, 1] },
                    '--cp-expand': { duration: full ? 0.28 : 0.24, ease: [0.22, 0.8, 0.23, 1] },
                  }
            }
            {...fileDropHandlers(onFiles, setDragging)}
            onKeyDown={(e) => {
              if (e.target instanceof Element && e.target.closest('dialog')) return
              if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing) return
              e.preventDefault()
              e.stopPropagation()
              onChange(full ? 'open' : 'minimized')
            }}
          >
            {!full && (
              <ResizeHandles
                panel={ref}
                size={size}
                change={(value, edge) => {
                  if (edge !== 'left') setAutoHeight(!edge)
                  setSize(value)
                }}
              />
            )}
            <div className="line cp-head">
              {heading ?? <span className="clip">{title}</span>}
              <Tooltip
                variant="quiet"
                {...interactive}
                className="end"
                hint={'Minimize ' + noun}
                aria-label={'Minimize ' + noun}
                onClick={() => onChange('minimized')}
              >
                <Minus />
              </Tooltip>
              <Tooltip
                variant="quiet"
                {...interactive}
                hint={resizeLabel}
                aria-label={resizeLabel}
                onClick={() => onChange(full ? 'open' : 'full')}
              >
                {full ? <Minimize2 /> : <Maximize2 />}
              </Tooltip>
              <Tooltip
                variant="quiet"
                {...interactive}
                hint={'Close ' + noun}
                aria-label={'Close ' + noun}
                onClick={() => onChange('closed')}
              >
                <X />
              </Tooltip>
            </div>
            <div className="cp-body">{children}</div>
            <AnimatePresence>
              {dragging && (
                <motion.div
                  role="status"
                  className="cp-file-drop"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={transition}
                >
                  <Upload />
                  Drop files to attach
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
