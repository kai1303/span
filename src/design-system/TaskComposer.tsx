import { useRef, useState } from 'react'
import { DraftDialog } from './DraftDialog'
import { draftChanged } from './draftChanges'
import { TaskProperties, type TaskAction } from './TaskProperties'
import { TaskIcon } from './TaskIcon'
import { TaskExtras } from './TaskExtras'
import { readTaskFiles, TaskAttachments } from './TaskAttachments'
import { Field, Input, MotionButton, TextArea, Toggle } from './primitives'
import { RichTextEditor, type RichTextProps } from './Writing'
import { useControlMotion } from './motion'
import { fileDropHandlers } from './corner/attachments'
import type { RecordItem } from '../workspace'
import type { TaskPlan } from '../domains/workspace/taskPlan'
import './task-composer.css'

export type TaskComposerProps = {
  initial: RecordItem
  items: RecordItem[]
  mentions: RichTextProps['mentions']
  save: (plan: TaskPlan) => Promise<void>
  close: () => void
}
export function TaskComposer({ initial, items, mentions, save, close }: TaskComposerProps) {
  const [baseline, reset] = useState<TaskPlan>(() => ({ task: initial, children: [], count: 2 }))
  const [plan, set] = useState(baseline)
  const [expanded, expand] = useState(false)
  const [more, repeat] = useState(false)
  const [estimate, showEstimate] = useState(false)
  const [date, showDate] = useState(false)
  const [people, showPeople] = useState(false)
  const [link, setLink] = useState<string>()
  const [dragging, highlight] = useState(false)
  const [reading, read] = useState(false)
  const [fileError, fail] = useState('')
  const [message, announce] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const title = useRef<HTMLTextAreaElement>(null)
  const { interactive } = useControlMotion()
  const { task } = plan
  const change = (patch: Partial<TaskPlan>) => set((prev) => ({ ...prev, ...patch }))
  const update = (patch: Partial<RecordItem>) =>
    set((prev) => ({ ...prev, task: { ...prev.task, ...patch } }))
  function choose(key: TaskAction) {
    if (key === 'date' || key === 'repeat') showDate(true)
    if (key === 'repeat') change({ repeat: plan.repeat ?? 'Weekly' })
    if (key === 'estimate') showEstimate(true)
    if (key === 'people') showPeople(true)
    if (key === 'link') setLink(link ?? '')
    if (key === 'child') change({ children: [...plan.children, ''] })
    requestAnimationFrame(() => {
      const form = title.current?.form
      if (!form) return
      if (key === 'date' || key === 'repeat' || key === 'people') {
        const label = key === 'people' ? 'People' : 'Due date'
        form.querySelector<HTMLButtonElement>('button[aria-label^="' + label + '"]')?.click()
      } else {
        const selector = key === 'estimate' ? '.tc-extra input[type=number]' : '[data-extra="' + key + '"]'
        Array.from(form.querySelectorAll<HTMLInputElement>(selector)).at(-1)?.focus()
      }
    })
  }
  async function attach(files: FileList) {
    if (reading || !files.length) return
    read(true)
    fail('')
    try {
      const current = task.attachments ?? []
      const added = await readTaskFiles(Array.from(files), current)
      update({ attachments: [...current, ...added] })
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not attach file.')
    } finally {
      read(false)
    }
  }
  function next() {
    const nextPlan = {
      task: { ...initial, id: crypto.randomUUID(), title: '', body: '' },
      children: [],
      count: 2,
    }
    set(nextPlan)
    reset(nextPlan)
    setLink(undefined)
    showEstimate(false)
    showPeople(false)
    showDate(false)
    fail('')
    announce('Created ' + task.title.trim())
    requestAnimationFrame(() => {
      title.current?.focus()
      title.current?.closest('.tc-body')?.scrollTo(0, 0)
    })
  }
  return (
    <DraftDialog
      title="Create issue"
      size="task"
      expanded={expanded}
      className="tc-form"
      dirty={draftChanged(plan, baseline) || !!link || reading}
      disabled={reading}
      close={close}
      onContinue={more ? next : undefined}
      action="Create issue"
      onSave={() => {
        if (!task.title.trim()) {
          title.current?.focus()
          throw Error('Enter an issue title.')
        }
        if (link && !['http:', 'https:'].includes(URL.parse(link)?.protocol ?? ''))
          throw Error('Enter an HTTP or HTTPS link.')
        return save({
          ...plan,
          task: { ...task, title: task.title.trim(), body: [task.body, link].filter(Boolean).join('\n\n') },
        })
      }}
      headerAction={
        <MotionButton
          {...interactive}
          variant="quiet"
          aria-label={expanded ? 'Collapse' : 'Expand'}
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          <TaskIcon name={expanded ? 'collapse' : 'expand'} />
        </MotionButton>
      }
      footerStart={(busy) => (
        <>
          <MotionButton
            {...interactive}
            className="tc-attach"
            aria-label="Attach images, files, or videos"
            disabled={busy || reading}
            onClick={() => picker.current?.click()}
          >
            <TaskIcon name="attach" />
          </MotionButton>
          <Input
            type="file"
            hidden
            multiple
            ref={picker}
            onChange={(e) => {
              if (e.target.files) void attach(e.target.files)
              e.target.value = ''
            }}
          />
          <Field className="tc-repeat">
            <Toggle disabled={busy} checked={more} onChange={(e) => repeat(e.target.checked)} />
            <span>Create more</span>
          </Field>
        </>
      )}
    >
      <div
        className="tc-body"
        data-drop={dragging || undefined}
        onClick={(event) => {
          if (event.target === event.currentTarget)
            event.currentTarget.querySelector<HTMLElement>('.vx-prose')?.focus()
        }}
        {...fileDropHandlers(attach, highlight)}
        onKeyDown={(e) => {
          if (e.defaultPrevented || e.nativeEvent.isComposing) return
          if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'o') {
            e.preventDefault()
            choose('child')
          }
          if (e.ctrlKey && e.key.toLowerCase() === 'l') {
            e.preventDefault()
            choose('link')
          }
        }}
      >
        <TextArea
          className="tc-title"
          rows={1}
          ref={title}
          data-initial
          autoComplete="off"
          maxLength={500}
          aria-label="Issue title"
          placeholder="Issue title"
          required
          value={task.title}
          onChange={(e) => update({ title: e.target.value.replace(/[\r\n]+/g, ' ') })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              e.currentTarget.form?.querySelector<HTMLElement>('.vx-prose')?.focus()
            }
          }}
        />
        <div className="tc-description">
          <RichTextEditor
            key={task.id}
            label="Issue description"
            placeholder="Add description…"
            templates={[]}
            mentions={mentions}
            value={task.body}
            onChange={(body) => update({ body })}
          />
        </div>
        <TaskExtras plan={plan} change={change} estimate={estimate} link={link} setLink={setLink} />
        <TaskAttachments
          files={task.attachments}
          remove={
            reading ? undefined : (i) => update({ attachments: task.attachments?.filter((_, j) => j !== i) })
          }
        />
        {reading && <small role="status">Attaching…</small>}
        {fileError && <div role="alert">{fileError}</div>}
        {message && (
          <small className="tc-created" role="status">
            {message}
          </small>
        )}
      </div>
      <TaskProperties
        item={task}
        items={items}
        choose={choose}
        update={update}
        showDate={date}
        showPeople={people}
      />
    </DraftDialog>
  )
}
