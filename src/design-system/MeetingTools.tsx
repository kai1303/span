import { useState, type ReactNode } from 'react'
import { ArrowUp, ChevronRight, Plus, X } from 'lucide-react'
import { Button, Checkbox, Field, Input } from './primitives'
import { RichTextEditor, type RichTextProps } from './Writing'
import { EventTimeRange, type CalendarEntry } from './EventDetailPanel'

type CheckItem = { title: string; done: boolean }
type ItemDraft = { value: string; set: (text: string) => void }
function AddItem({
  label,
  onAdd,
  disabled,
  draft,
}: {
  draft?: ItemDraft
  label: string
  onAdd: (title: string) => Promise<void> | void
  disabled?: boolean
}) {
  const [text, edit] = useState('')
  const { value, set } = draft ?? { value: text, set: edit }
  async function add() {
    if (!value.trim() || disabled) return
    await onAdd(value.trim())
    set('')
  }
  return (
    <div className="line ev-add">
      <Plus />
      <Input
        variant="plain"
        disabled={disabled}
        aria-label={label}
        placeholder={label}
        maxLength={500}
        value={value}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.metaKey && !e.ctrlKey) {
            e.preventDefault()
            void add().catch(() => {})
          }
          if (e.key === 'Escape' && value) {
            e.preventDefault()
            e.stopPropagation()
            set('')
          }
        }}
      />
      {value.trim() && (
        <Button
          variant="pill"
          disabled={disabled}
          aria-label={'Confirm ' + label.toLowerCase()}
          onClick={() => void add().catch(() => {})}
        >
          <ArrowUp />
        </Button>
      )}
    </div>
  )
}
export function MeetingPreparation({
  topics,
  change,
  disabled,
  draft,
}: {
  draft?: ItemDraft
  topics: CheckItem[]
  change: (next: CheckItem[]) => void
  disabled?: boolean
}) {
  return (
    <div className="ev-section">
      <h3>
        Preparation{' '}
        {topics.length > 0 && (
          <small>
            {topics.filter((t) => t.done).length}/{topics.length}
          </small>
        )}
      </h3>
      {topics.map((t, i) => (
        <div className="line ev-task" key={i}>
          <Field className="line">
            <Checkbox
              disabled={disabled}
              checked={t.done}
              onChange={() => change(topics.map((v, j) => (i === j ? { ...t, done: !t.done } : v)))}
            />
            <span data-done={t.done}>{t.title}</span>
          </Field>
          <Button
            variant="quiet"
            className="end"
            disabled={disabled}
            aria-label={'Remove ' + t.title}
            onClick={() => change(topics.filter((_, j) => i !== j))}
          >
            <X />
          </Button>
        </div>
      ))}
      <AddItem
        label="Add a talking point"
        draft={draft}
        disabled={disabled}
        onAdd={(title) => change([...topics, { title, done: false }])}
      />
    </div>
  )
}
export function MeetingNotes(props: Omit<RichTextProps, 'label'>) {
  return (
    <div className="ev-section">
      <h3>Private notes</h3>
      <RichTextEditor label="Private notes" placeholder="Capture discussion and decisions…" {...props} />
    </div>
  )
}
type Action = CheckItem & { id: string }
export function ActionItemList({
  rows,
  add,
  toggle,
  open,
  disabled,
}: {
  rows: Action[]
  add: (value: string) => Promise<void> | void
  toggle: (id: string) => void
  open: (id: string) => void
  disabled?: boolean
}) {
  return (
    <div className="ev-section">
      <h3>Action items</h3>
      {rows.map((r) => (
        <div className="line ev-task" key={r.id}>
          <Checkbox aria-label={r.title} disabled={disabled} checked={r.done} onChange={() => toggle(r.id)} />
          <Button disabled={disabled} className="ev-open" data-done={r.done} onClick={() => open(r.id)}>
            {r.title}
          </Button>
        </div>
      ))}
      <AddItem label="Add a follow-up task" disabled={disabled} onAdd={add} />
    </div>
  )
}
export function MeetingHistory({
  events,
  open,
  empty,
}: {
  events: CalendarEntry[]
  open: (id: string) => void
  empty?: ReactNode
}) {
  const [all, expand] = useState(false)
  if (!events.length && !empty) return null
  return (
    <div className="ev-section">
      <h3>Previous meetings</h3>
      {!events.length && empty}
      {events.slice(0, all ? undefined : 3).map((e) => (
        <Button key={e.id} className="line ev-history" onClick={() => open(e.id)}>
          <span className="clip">{e.title}</span>
          <small className="end">
            <EventTimeRange event={e} full />
          </small>
          <ChevronRight />
        </Button>
      ))}
      {events.length > 3 && (
        <Button variant="quiet" onClick={() => expand(!all)}>
          {all ? 'Show fewer' : 'Show all ' + events.length}
        </Button>
      )}
    </div>
  )
}
