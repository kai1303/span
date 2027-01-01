import { registerToastDialog } from './Toaster'
import { useEffectEvent, useLayoutEffect, useRef, type ReactNode } from 'react'
import { motion, useIsPresent, type MotionProps } from 'motion/react'
import { MotionButton } from './actions'
import { useControlMotion } from '../motion'
import './modal.css'

const cornerMotion = {
  initial: { opacity: 0, y: 14, scale: 0.965 },
  animate: { opacity: 1, y: 0, scale: 1 },
  transition: { duration: 0.23, ease: [0.2, 0.8, 0.2, 1] },
  exit: { opacity: 0, y: 10, scale: 0.975, transition: { duration: 0.15, ease: 'easeIn' } },
} satisfies MotionProps

// Resolve the preview bounds again on exit in case the reader or chat resized.
// A uniform scale keeps diagram labels and lines in proportion throughout.
function viewerMotion(origin: HTMLElement): MotionProps {
  return {
    initial: 'preview',
    animate: 'expanded',
    exit: 'preview',
    variants: {
      preview: () => {
        const { left, top, width, height } = origin.getBoundingClientRect()
        return {
          x: left + width / 2 - window.innerWidth / 2,
          y: top + height / 2 - window.innerHeight / 2,
          scale: Math.min(width / window.innerWidth, height / window.innerHeight),
          opacity: 0,
          transition: { duration: 0.22, ease: [0.4, 0, 0.2, 1] },
        }
      },
      expanded: {
        x: 0,
        y: 0,
        scale: 1,
        opacity: 1,
        transition: { duration: 0.32, ease: [0.22, 0.8, 0.24, 1], opacity: { duration: 0.12 } },
      },
    },
  }
}

type Props = {
  title: string
  onClose: () => void
  children: ReactNode
  headerAction?: ReactNode
  side?: ReactNode
  footer?: ReactNode
  size?: 'regular' | 'project' | 'command' | 'compact' | 'event' | 'drawer' | 'task' | 'corner' | 'viewer'
  origin?: HTMLElement
  expanded?: boolean
  contentKey?: string
  describedBy?: string
  busy?: boolean
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  headerAction,
  side,
  size = 'regular',
  contentKey,
  describedBy,
  origin,
  expanded,
  busy,
}: Props) {
  const corner = size === 'corner'
  const drawer = size === 'event' || size === 'drawer'
  const ref = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const { interactive, reduced, transition } = useControlMotion()
  const present = useIsPresent()
  const closing = !present && corner
  const dismiss = useEffectEvent(onClose)
  useLayoutEffect(() => {
    if (!corner || closing || busy) return
    const dialog = ref.current!
    // Wait for a click so scrolling or dragging out of the editor doesn't dismiss the preview.
    let startedInside = false
    function start(event: PointerEvent) {
      startedInside = event.composedPath().includes(dialog)
    }
    function outside(event: MouseEvent) {
      if (event.button !== 0 || (event.detail > 0 && startedInside)) return
      if (event.composedPath().includes(dialog) || document.querySelector('dialog:modal')) return
      dismiss()
    }
    document.addEventListener('pointerdown', start, true)
    document.addEventListener('click', outside, true)
    return () => {
      document.removeEventListener('pointerdown', start, true)
      document.removeEventListener('click', outside, true)
    }
  }, [corner, closing, busy])
  const animation =
    size === 'viewer' && origin && !reduced
      ? viewerMotion(origin)
      : corner && !reduced
        ? cornerMotion
        : {
            initial: reduced
              ? (false as const)
              : drawer
                ? { opacity: 0, x: 24 }
                : { opacity: 0, scale: 0.985 },
            animate: { opacity: 1, scale: 1, ...(drawer ? { x: 0 } : {}) },
            transition,
          }
  useLayoutEffect(() => {
    const dialog = ref.current!
    if (closing) {
      if (dialog.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true })
      return
    }
    // A related record replaces the corner content without a new trigger outside the dialog.
    const active = document.activeElement
    if (active instanceof HTMLElement && active !== document.body && !dialog.contains(active))
      trigger.current = active
    const previous = trigger.current
    if (!corner) dialog.showModal()
    const unregister = corner ? undefined : registerToastDialog(dialog)
    const target =
      dialog.querySelector<HTMLElement>('[data-initial]:not(:disabled)') ??
      dialog.querySelector<HTMLElement>(
        'input:not([type=hidden],[hidden],[tabindex="-1"]):enabled,textarea:enabled,form button:enabled',
      )
    target?.focus({ preventScroll: true })
    return () => {
      unregister?.()
      if (!corner) dialog.close()
      // Nested confirmation dialogs can still own focus until React removes the subtree.
      if (previous)
        queueMicrotask(() => {
          if (previous.isConnected && document.activeElement === document.body)
            previous.focus({ preventScroll: true })
        })
    }
  }, [corner, contentKey, closing])
  return (
    <motion.dialog
      ref={ref}
      open={corner || undefined}
      inert={closing}
      aria-modal={corner ? false : undefined}
      className="ds-modal"
      data-size={size}
      data-exiting={(size === 'viewer' && !present) || undefined}
      data-expanded={expanded || undefined}
      data-side={side ? true : undefined}
      aria-label={title}
      aria-describedby={describedBy}
      aria-busy={busy}
      {...animation}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
        event.preventDefault()
        event.stopPropagation()
        if (!busy && !event.repeat) onClose()
      }}
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (!busy) onClose()
      }}
      onClick={(event) => {
        if (corner || event.target !== event.currentTarget || busy) return
        const { left, top, right, bottom } = event.currentTarget.getBoundingClientRect()
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom)
          onClose()
      }}
    >
      {size === 'command' ? (
        children
      ) : (
        <>
          <div className="ds-modal-heading" inert={busy}>
            {size !== 'task' && <span style={{ marginRight: 'auto' }}>{title}</span>}
            {headerAction}
            <MotionButton
              {...interactive}
              variant="quiet"
              disabled={busy}
              data-initial={drawer || corner ? true : undefined}
              aria-label="Close"
              onClick={onClose}
            >
              <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden>
                <path d="M2.96967 2.96967C3.26256 2.67678 3.73744 2.67678 4.03033 2.96967L8 6.939L11.9697 2.96967C12.2626 2.67678 12.7374 2.67678 13.0303 2.96967C13.3232 3.26256 13.3232 3.73744 13.0303 4.03033L9.061 8L13.0303 11.9697C13.2966 12.2359 13.3208 12.6526 13.1029 12.9462L13.0303 13.0303C12.7374 13.3232 12.2626 13.3232 11.9697 13.0303L8 9.061L4.03033 13.0303C3.73744 13.3232 3.26256 13.3232 2.96967 13.0303C2.67678 12.7374 2.67678 12.2626 2.96967 11.9697L6.939 8L2.96967 4.03033C2.7034 3.76406 2.6792 3.3474 2.89705 3.05379L2.96967 2.96967Z" />
              </svg>
            </MotionButton>
          </div>
          <div key={contentKey} className="ds-modal-content">
            {children}
          </div>
          {footer && <div className="ds-modal-footer">{footer}</div>}
        </>
      )}
      {side}
    </motion.dialog>
  )
}
