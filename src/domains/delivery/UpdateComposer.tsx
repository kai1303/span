import { captureSave } from '../../design-system/primitives/inlineEdit'
import { useSaveStatus } from '../../design-system/useSaveStatus'
import { useRef, useState } from 'react'
import { Check, PencilLine } from 'lucide-react'
import { motion, AnimatePresence } from 'motion/react'
import { MotionButton, TextArea, Disclosure } from '../../design-system/primitives'
import { colors } from './colors'
import { HealthUpdateCard, SaveButton, useControlMotion } from '../../design-system'
import { dateKey } from '../../design-system/dates'
import { shortDate } from '../../collections/labels'
import type { RecordItem } from '../../workspace'
import { projectUpdate, type Review } from './review'

type Props = {
  review: Review
  today: string
  save: (r: RecordItem) => Promise<void>
  editing: boolean
  edit: (value: boolean) => void
}
export function UpdateComposer({ review, today, save, editing, edit }: Props) {
  const { reveal, interactive } = useControlMotion()
  const { project, updates } = review
  const [text, setText] = useState('')
  const [result, setResult] = useState<'idle' | 'pending' | 'done'>('idle')
  const [error, fail] = useState('')
  const button = useRef<HTMLButtonElement>(null)
  const pending = result === 'pending'
  const saveStatus = useSaveStatus(pending)
  const latest = updates[0]
  function card(note: RecordItem) {
    const health = note.health
    return (
      <HealthUpdateCard
        key={note.id}
        date={shortDate(note.start || dateKey(new Date(note.updated)), today)}
        text={note.body}
        health={health}
        color={colors[health as keyof typeof colors]}
        progress={note.unit === 'tasks' ? note.value + ' of ' + note.goal + ' tasks completed' : undefined}
      />
    )
  }
  function close() {
    edit(false)
    setText('')
    fail('')
    requestAnimationFrame(() => button.current?.focus({ preventScroll: true }))
  }
  async function submit() {
    if (pending || !text.trim()) return
    setResult('pending')
    fail('')
    try {
      await save(projectUpdate(project, text, today, review))
      setResult('done')
      close()
    } catch (e) {
      setResult('idle')
      fail(e instanceof Error ? e.message : 'Unable to save. Try again.')
    }
  }
  return (
    <div className="pr-update">
      <div className="line">
        <h2>{editing ? 'New update' : 'Latest update'}</h2>
        <small className="line end" role="status">
          {pending ? (
            saveStatus
          ) : result === 'done' ? (
            <motion.span className="line" {...reveal}>
              <Check />
              Saved
            </motion.span>
          ) : null}
        </small>
      </div>
      {editing ? (
        <motion.form
          {...reveal}
          aria-busy={pending}
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
          onKeyDownCapture={(e) => captureSave(e, submit)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape') {
              e.stopPropagation()
              if (!pending) close()
            }
          }}
        >
          <TextArea
            autoFocus
            required
            rows={3}
            maxLength={1200}
            readOnly={pending}
            aria-label="Project update"
            placeholder="What changed? What needs a decision?"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <AnimatePresence>
            {error && (
              <motion.p role="alert" {...reveal}>
                {error}
              </motion.p>
            )}
          </AnimatePresence>
          <div className="line">
            <MotionButton variant="pill" disabled={pending} onClick={close} {...interactive}>
              Cancel
            </MotionButton>
            <span className="end">
              <SaveButton disabled={!text.trim()} pending={pending} />
            </span>
          </div>
        </motion.form>
      ) : (
        <motion.div {...reveal} key={latest?.id ?? 'empty'}>
          {latest ? card(latest) : <p>No updates yet.</p>}
          <MotionButton
            variant="pill"
            ref={button}
            {...interactive}
            onClick={() => {
              setResult('idle')
              edit(true)
            }}
          >
            <PencilLine />
            Write update
          </MotionButton>
          {updates.length > 1 && (
            <Disclosure label={'Previous updates (' + (updates.length - 1) + ')'}>
              {updates.slice(1).map(card)}
            </Disclosure>
          )}
        </motion.div>
      )}
    </div>
  )
}
