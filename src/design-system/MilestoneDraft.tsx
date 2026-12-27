import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Plus, Diamond, CalendarPlus, X, ChevronRight } from 'lucide-react'
import { Panel, Button, MotionButton, DatePicker, Input, TextArea } from './primitives'
import { ConfirmDialog } from './ConfirmDialog'
import { draftChanged } from './draftChanges'
import type { RecordItem } from '../workspace'
import { useControlMotion } from './motion'
type Props = {
  rows: RecordItem[]
  change: (rows: RecordItem[]) => void
  draft?: RecordItem
  edit: (r?: RecordItem) => void
  create: () => RecordItem
}
export function MilestoneDraft({ rows, change, draft, edit, create }: Props) {
  const [expanded, toggle] = useState(true)
  const { interactive, reveal, transition } = useControlMotion()
  const ref = useRef<HTMLInputElement>(null)
  const add = useRef<HTMLButtonElement>(null)
  const [confirm, ask] = useState(false)
  const existing = rows.find((r) => r.id === draft?.id)
  const exists = !!existing
  function cancel() {
    if (existing ? draftChanged(existing, draft) : draft?.title || draft?.body || draft?.target) ask(true)
    else done()
  }
  useEffect(() => {
    if (draft) {
      ref.current?.focus({ preventScroll: true })
      ref.current?.closest('section')?.scrollIntoView({ block: 'nearest' })
    }
  }, [draft?.id])
  function done() {
    ask(false)
    edit()
    requestAnimationFrame(() => add.current?.focus({ preventScroll: true }))
  }
  function accept() {
    if (!draft?.title.trim()) return ref.current?.focus()
    const row = { ...draft, title: draft.title.trim() }
    change(exists ? rows.map((r) => (r.id === row.id ? row : r)) : [...rows, row])
    toggle(true)
    done()
  }
  return (
    <Panel className="pc-miles">
      {draft ? (
        <motion.div
          {...reveal}
          className="pc-milestone-form"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              cancel()
            }
          }}
        >
          <div>{exists ? 'Edit milestone' : 'Create milestone'}</div>
          <div className="line">
            <Diamond />
            <Input
              ref={ref}
              variant="plain"
              aria-label="Milestone name"
              maxLength={500}
              placeholder="Milestone name"
              value={draft.title}
              onChange={(e) => edit({ ...draft, title: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  accept()
                }
              }}
            />
            <div className="pc-due" data-set={!!draft.target}>
              <DatePicker
                icon={<CalendarPlus />}
                label="Choose date"
                value={draft.target}
                onChange={(target) => edit({ ...draft, target })}
              />
            </div>
          </div>
          <TextArea
            aria-label="Milestone description"
            placeholder="Add a description…"
            value={draft.body}
            onChange={(e) => edit({ ...draft, body: e.target.value })}
          />
          <div className="line">
            <Button className="ds-trigger end" onClick={cancel}>
              Cancel
            </Button>
            <MotionButton {...interactive} variant="primary" onClick={accept}>
              {exists ? 'Save milestone' : 'Add milestone'}
            </MotionButton>
          </div>
        </motion.div>
      ) : (
        <>
          <div className="line">
            <Button className="line" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
              Milestones{' '}
              {rows.length > 0 && (
                <>
                  {rows.length}{' '}
                  <motion.span animate={{ rotate: expanded ? 90 : 0 }} transition={transition}>
                    <ChevronRight />
                  </motion.span>
                </>
              )}
            </Button>
            <MotionButton
              ref={add}
              {...interactive}
              variant="quiet"
              className="end"
              aria-label="Add milestone"
              onClick={() => edit(create())}
            >
              <Plus /> Add
            </MotionButton>
          </div>
          <AnimatePresence initial={false}>
            {expanded &&
              rows.map((r) => (
                <motion.div className="line pc-mile" key={r.id} {...reveal}>
                  <Button className="line" onClick={() => edit(r)}>
                    <Diamond />
                    <span className="clip">{r.title}</span>
                  </Button>
                  <small className="end">{r.target}</small>
                  <Button
                    variant="quiet"
                    aria-label={'Remove ' + r.title}
                    onClick={() => change(rows.filter((m) => m.id !== r.id))}
                  >
                    <X />
                  </Button>
                </motion.div>
              ))}
          </AnimatePresence>
        </>
      )}
      {confirm && (
        <ConfirmDialog
          title="Discard milestone changes?"
          action="Discard changes"
          cancel="Keep editing"
          onCancel={() => ask(false)}
          onConfirm={done}
        >
          Only the unsaved milestone changes will be lost. Your project draft will stay open.
        </ConfirmDialog>
      )}
    </Panel>
  )
}
