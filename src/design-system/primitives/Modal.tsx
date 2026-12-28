import { registerToastDialog } from './Toaster'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { MotionButton } from './actions'
import { useControlMotion } from '../motion'
import './modal.css'

type Props = {
  title: string
  onClose: () => void
  children: ReactNode
  headerAction?: ReactNode
  side?: ReactNode
  footer?: ReactNode
  size?: 'regular' | 'project' | 'command' | 'compact' | 'event' | 'drawer' | 'task' | 'corner'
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
  expanded,
  busy,
}: Props) {
  const corner = size === 'corner'
  const drawer = size === 'event' || size === 'drawer'
  const ref = useRef<HTMLDialogElement>(null)
  const { interactive, reduced, transition } = useControlMotion()
  useLayoutEffect(() => {
    const dialog = ref.current!
    const previous = document.activeElement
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
      if (previous instanceof HTMLElement && previous !== document.body)
        queueMicrotask(() => {
          if (previous.isConnected && document.activeElement === document.body)
            previous.focus({ preventScroll: true })
        })
    }
  }, [corner, contentKey])
  return (
    <motion.dialog
      ref={ref}
      open={corner || undefined}
      aria-modal={corner ? false : undefined}
      className="ds-modal"
      data-size={size}
      data-expanded={expanded || undefined}
      data-side={side ? true : undefined}
      aria-label={title}
      aria-describedby={describedBy}
      aria-busy={busy}
      initial={reduced ? false : drawer ? { opacity: 0, x: 24 } : { opacity: 0, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1, ...(drawer ? { x: 0 } : {}) }}
      transition={transition}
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
        if (event.target !== event.currentTarget || busy) return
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
