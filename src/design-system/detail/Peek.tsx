import { registerToastDialog } from '../primitives/Toaster'
import { useId, useLayoutEffect, useRef } from 'react'
import { motion } from 'motion/react'
import { ArrowUpRight, X } from 'lucide-react'
import { Button, MotionButton } from '../primitives'
import { useControlMotion } from '../motion'
import './peek.css'

type PeekProps = {
  title: string
  identifier: string
  description: string
  status: string
  detail?: string
  onOpen: () => void
  onClose: () => void
}

export function Peek({ title, identifier, description, status, detail, onOpen, onClose }: PeekProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const titleRef = useRef<HTMLHeadingElement>(null)
  const { reveal, interactive } = useControlMotion()

  useLayoutEffect(() => {
    const dialog = ref.current!
    const trigger = document.activeElement
    dialog.showModal()
    const unregister = registerToastDialog(dialog)
    titleRef.current?.focus({ preventScroll: true })
    return () => {
      unregister()
      dialog.close()
      if (trigger instanceof HTMLElement && trigger.isConnected && document.activeElement === document.body) {
        trigger.focus({ preventScroll: true })
      }
    }
  }, [])

  return (
    <dialog
      ref={ref}
      className="ds-peek"
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        event.stopPropagation()
        if (event.target === event.currentTarget) onClose()
      }}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key !== ' ' && event.key !== 'Enter' && event.key !== 'Escape') return
        if (event.key !== 'Escape' && event.target instanceof HTMLButtonElement) return
        event.preventDefault()
        if (event.repeat) return
        if (event.key === 'Enter') onOpen()
        else onClose()
      }}
    >
      <motion.div className="dialog-body" {...reveal}>
        <div className="line modal-heading">
          <small>{identifier}</small>
          <MotionButton
            {...interactive}
            variant="quiet"
            className="end"
            aria-label="Close preview"
            onClick={onClose}
          >
            <X />
          </MotionButton>
        </div>
        <h1 ref={titleRef} tabIndex={-1} id={heading}>
          {title}
        </h1>
        <div className="line ds-peek-meta">
          <span>{status}</span>
          {detail && <small>{detail}</small>}
        </div>
        <p tabIndex={0} className="ds-peek-body">
          {description || 'No description'}
        </p>
        <div className="line foot">
          <small>Space to close</small>
          <Button variant="action" className="end" onClick={onOpen}>
            <ArrowUpRight />
            Open
            <kbd>↵</kbd>
          </Button>
        </div>
      </motion.div>
    </dialog>
  )
}
