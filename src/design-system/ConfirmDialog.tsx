import { useEffect, useId, useRef, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { Modal, MotionButton } from './primitives'
import { useControlMotion } from './motion'
import './draft-dialog.css'

type Props = {
  title: string
  children: ReactNode
  action: string
  cancel?: string
  pendingLabel?: string
  pending?: boolean
  disabled?: boolean
  error?: string
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  title,
  children,
  action,
  cancel = 'Cancel',
  pendingLabel,
  pending,
  disabled,
  error,
  onConfirm,
  onCancel,
}: Props) {
  const description = useId()
  const cancelButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (error && !pending) cancelButton.current?.focus()
  }, [error, pending])
  const { interactive, reveal, transition } = useControlMotion()
  return (
    <Modal
      title={title}
      size="compact"
      describedBy={description}
      onClose={onCancel}
      busy={pending}
      footer={
        <>
          <MotionButton
            {...interactive}
            variant="pill"
            ref={cancelButton}
            data-initial
            disabled={pending}
            onClick={onCancel}
          >
            {cancel}
          </MotionButton>
          <MotionButton
            variant="pill"
            className="ds-destructive"
            whileHover={{ filter: 'brightness(1.12)' }}
            whileFocus={{ filter: 'brightness(1.12)' }}
            whileTap={{ opacity: 0.8 }}
            transition={transition}
            disabled={pending || disabled}
            aria-busy={pending}
            onClick={onConfirm}
          >
            {pending && pendingLabel ? pendingLabel : action}
          </MotionButton>
        </>
      }
    >
      <div id={description} className="ds-confirm-copy">
        {children}
      </div>
      {error && (
        <motion.div {...reveal} className="ds-draft-error" role="alert">
          {error}
        </motion.div>
      )}
    </Modal>
  )
}
