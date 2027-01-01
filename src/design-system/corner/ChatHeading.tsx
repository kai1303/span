import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import { motion } from 'motion/react'
import { useControlMotion } from '../motion'
import { Button, Input, LoadingIndicator, Tooltip } from '../primitives'
import { finishesEdit } from '../primitives/inlineEdit'
import { titleLimit, validTitle } from './agent'

type Props = {
  title: string
  revision: number
  pending: boolean
  rename: (title: string, revision: number) => Promise<boolean>
}

const conflict = 'Title changed elsewhere. Cancel and reopen to edit the latest title.'

export function ChatHeading({ title, revision, pending, rename }: Props) {
  const { update } = useControlMotion()
  const button = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const restore = useRef(false)
  const errorId = useId()
  const [edit, setEdit] = useState<{ value: string; revision: number }>()
  const [error, report] = useState('')
  const editing = !!edit
  useLayoutEffect(() => {
    if (editing) {
      input.current?.focus()
      input.current?.select()
    } else if (restore.current) {
      button.current?.focus({ preventScroll: true })
      restore.current = false
    }
  }, [editing])

  if (!edit)
    return (
      <Tooltip
        ref={button}
        className="cp-title"
        hint="Rename chat"
        aria-label={'Rename chat: ' + title}
        aria-busy={pending}
        disabled={pending}
        onClick={() => {
          report('')
          setEdit({ value: title, revision })
        }}
      >
        <span className="clip">{title}</span>
      </Tooltip>
    )

  const value = validTitle(edit.value)
  const stale = edit.revision !== revision
  const issue = stale ? conflict : error
  function finish() {
    const focused = document.activeElement
    restore.current = focused === document.body || !!input.current?.parentElement?.contains(focused)
    setEdit(undefined)
  }
  async function save() {
    if (!edit || !value || pending || stale) return
    report('')
    try {
      if (await rename(value, edit.revision)) return finish()
      report(conflict)
    } catch {
      report('Couldn’t rename this chat. Try again.')
    }
    // Disabling a clicked Save button can leave focus on the document.
    if (document.activeElement === document.body) input.current?.focus()
  }
  function change(text: string) {
    if (pending || stale) return
    report('')
    setEdit({ revision, value: [...text].slice(0, titleLimit).join('') })
  }
  return (
    <motion.div
      {...update}
      className="line cp-title-edit"
      aria-busy={pending}
      onKeyDown={(e) => {
        if (!finishesEdit(e.nativeEvent, e.target === input.current)) return
        e.stopPropagation()
        e.preventDefault()
        if (pending || e.repeat) return
        if (e.key === 'Escape') finish()
        else void save()
      }}
    >
      <Input
        ref={input}
        aria-label="Chat title"
        aria-invalid={!value || stale}
        aria-describedby={issue ? errorId : undefined}
        autoComplete="off"
        value={edit.value}
        readOnly={pending || stale}
        onChange={(e) => {
          if ((e.nativeEvent as InputEvent).isComposing) setEdit({ ...edit, value: e.target.value })
          else change(e.target.value)
        }}
        onCompositionEnd={(e) => change(e.currentTarget.value)}
      />
      <Button variant="quiet" aria-label="Save title" disabled={pending || stale || !value} onClick={save}>
        {pending ? <LoadingIndicator label="Saving title" /> : <Check />}
      </Button>
      <Button variant="quiet" aria-label="Cancel rename" disabled={pending} onClick={finish}>
        <X />
      </Button>
      {issue && (
        <small className="cp-title-error" role="alert" id={errorId}>
          {issue}
        </small>
      )}
    </motion.div>
  )
}
