import { captureSave } from './primitives/inlineEdit'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { Trash2 } from 'lucide-react'
import { Modal, MotionButton, KeyboardShortcut, Tooltip } from './primitives'
import { useControlMotion } from './motion'
import { SaveButton } from './SaveButton'
import { ConfirmDialog } from './ConfirmDialog'
import './draft-dialog.css'

export type Removal = {
  name: string
  title: string
  linked?: number
  remove: () => Promise<void>
}
type Props = {
  title: string
  action: string
  dirty: boolean
  disabled?: boolean
  working?: boolean
  onSave: () => Promise<void> | void
  close: () => void
  removal?: Removal
  className?: string
  children: ReactNode
  size?: 'drawer' | 'regular' | 'compact' | 'project' | 'task'
  expanded?: boolean
  footerStart?: (busy: boolean) => ReactNode
  onContinue?: () => void
  discardMessage?: string
  headerAction?: ReactNode
  side?: (requestClose: () => void, busy: boolean) => ReactNode
  dismissSide?: () => void
}

export function DraftDialog({
  title,
  action,
  dirty,
  disabled,
  working,
  onSave,
  close,
  removal,
  className,
  children,
  size,
  expanded,
  footerStart,
  onContinue,
  discardMessage,
  headerAction,
  side,
  dismissSide,
}: Props) {
  const form = useId()
  const [prompt, ask] = useState<'discard' | 'delete'>()
  const [pending, wait] = useState<'save' | 'delete'>()
  const locked = useRef(false)
  const [error, report] = useState('')
  const errorMessage = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (error) errorMessage.current?.focus({ preventScroll: true })
  }, [error])
  const [deleteError, failed] = useState('')
  const { interactive, reveal } = useControlMotion()
  const busy = !!pending || !!working
  const minimal = (size === 'project' || size === 'task') && !removal
  useEffect(() => {
    if (!dirty && !busy) return
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [dirty, busy])
  const requestClose = () => {
    if (working || locked.current || prompt) return
    if (dirty) ask('discard')
    else close()
  }
  async function perform(operation: 'save' | 'delete') {
    const deleting = operation === 'delete'
    if (working || locked.current || (deleting ? !removal || prompt !== 'delete' : disabled || prompt)) return
    locked.current = true
    wait(operation)
    const feedback = deleting ? failed : report
    feedback('')
    try {
      if (deleting) await removal!.remove()
      else await onSave()
      if (!deleting && onContinue) {
        locked.current = false
        wait(undefined)
        onContinue()
      } else close()
    } catch (e) {
      locked.current = false
      wait(undefined)
      feedback(
        e instanceof Error
          ? e.message
          : deleting
            ? 'Could not delete this record.'
            : 'Could not save changes.',
      )
    }
  }
  return (
    <>
      <Modal
        title={title}
        size={size}
        expanded={expanded}
        busy={busy}
        onClose={dismissSide ?? requestClose}
        headerAction={headerAction}
        side={side?.(requestClose, busy)}
        footer={
          <>
            {error && (
              <motion.div
                {...reveal}
                role="alert"
                tabIndex={-1}
                ref={errorMessage}
                className="ds-draft-error"
              >
                {error}
              </motion.div>
            )}
            {footerStart?.(busy)}
            {removal && (
              <Tooltip
                {...interactive}
                className="ds-remove"
                variant="quiet"
                disabled={busy}
                aria-label="Delete"
                hint={'Delete ' + removal.name}
                onClick={() => {
                  failed('')
                  ask('delete')
                }}
              >
                <Trash2 />
                <span>Delete</span>
              </Tooltip>
            )}
            {!minimal && (
              <MotionButton {...interactive} variant="pill" disabled={busy} onClick={requestClose}>
                Cancel
              </MotionButton>
            )}
            <SaveButton form={form} pending={pending === 'save'} disabled={disabled || busy} label={action} />
            {!minimal && (
              <span className="ds-save-keys" aria-hidden>
                <KeyboardShortcut
                  compact
                  keys={[/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl', '↵']}
                />
              </span>
            )}
          </>
        }
      >
        <form
          id={form}
          className={className}
          inert={busy}
          data-draft=""
          onSubmit={(event) => {
            event.preventDefault()
            void perform('save')
          }}
          onInput={() => report('')}
          onChange={() => report('')}
          onKeyDownCapture={(event) =>
            captureSave(event, () => {
              if (!disabled) event.currentTarget.requestSubmit()
            })
          }
          onKeyDown={(event) => {
            if (event.defaultPrevented || event.key !== 'Enter' || event.nativeEvent.isComposing) return
            if (event.target instanceof HTMLInputElement && !event.target.hasAttribute('data-enter-submit')) {
              event.preventDefault()
            }
          }}
        >
          {children}
        </form>
      </Modal>
      {prompt === 'discard' && (
        <ConfirmDialog
          title="Discard changes?"
          action="Discard changes"
          cancel="Keep editing"
          onCancel={() => ask(undefined)}
          onConfirm={close}
        >
          {discardMessage ?? 'Your unsaved changes will be lost.'}
        </ConfirmDialog>
      )}
      {prompt === 'delete' && removal && (
        <ConfirmDialog
          title={'Delete ' + removal.name + '?'}
          action="Delete"
          pending={pending === 'delete'}
          pendingLabel="Deleting…"
          error={deleteError}
          onCancel={() => ask(undefined)}
          onConfirm={() => void perform('delete')}
        >
          <strong>“{removal.title}”</strong> will be deleted. This can’t be undone.
          {!!removal.linked && (
            <p>
              {removal.linked === 1
                ? '1 linked record will remain'
                : removal.linked + ' linked records will remain'}{' '}
              in your workspace without this link.
            </p>
          )}
        </ConfirmDialog>
      )}
    </>
  )
}
