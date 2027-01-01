import { ScanSearch } from 'lucide-react'
import { isContributor } from '../domains/workspace/identity'
import { TaskContext } from '../domains/workspace/TaskContext'
import { useLayoutEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { Button, MotionButton, Notice } from '../design-system/primitives'
import { useControlMotion } from '../design-system/motion'
import { IssueTools } from '../design-system/detail/IssueTools'
import { IssueIcon } from '../design-system/detail/IssueIcon'
import { InlineText } from '../design-system/detail'
import { TaskProperties } from '../design-system/TaskProperties'
import { ConfirmDialog } from '../design-system/ConfirmDialog'
import { EditableRecordList } from '../collections/RecordList'
import type { DetailProps } from '../domains/contracts'
import { related } from '../domains/workspace/domain'
import { Notes } from './Notes'
import { Activity } from './Activity'
import type { Draft } from './drafts'
import { IssueHeader } from './IssueHeader'
import { SubIssue } from './SubIssue'
import './issue-detail.css'

type Props = DetailProps & {
  draft: Draft
  investigateIssue?: () => void
  save: (row: DetailProps['item']) => Promise<void>
  remove: (row: DetailProps['item']) => Promise<void>
  show: () => void
  back: () => void
}
export function IssueDetail({
  draft,
  items,
  item,
  edit,
  open,
  today,
  show,
  back,
  save,
  remove,
  investigateIssue,
}: Props) {
  const { update, commit, error } = draft
  const { interactive, reveal } = useControlMotion()
  const viewport = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const [compact, narrow] = useState(false)
  const [adding, add] = useState(false)
  const [showDate, setDate] = useState(false)
  const [confirm, ask] = useState(false)
  const [deleting, wait] = useState(false)
  const [failure, fail] = useState('')
  useLayoutEffect(() => {
    const root = viewport.current!
    const check = () => {
      narrow(root.clientWidth < 840)
      root.toggleAttribute('data-end', root.scrollTop + root.clientHeight >= root.scrollHeight - 2)
    }
    check()
    const observer = new ResizeObserver(check)
    observer.observe(root)
    if (root.firstElementChild) observer.observe(root.firstElementChild)
    root.focus({ preventScroll: true })
    return () => observer.disconnect()
  }, [])
  const list = { items, open, today, save }
  const project = items.find((row) => row.id === item.projectId && row.kind === 'project')
  const children = items.filter((row) => row.kind === 'issue' && row.sourceId === item.id)
  const others = items.filter(
    (row) =>
      related(row, item) &&
      row.id !== item.projectId &&
      row.id !== item.owner &&
      !item.people?.includes(row.id) &&
      !children.includes(row),
  )
  function begin() {
    add(true)
    requestAnimationFrame(() =>
      viewport.current?.querySelector<HTMLInputElement>('[aria-label="Subtask title"]')?.focus(),
    )
  }
  function due() {
    setDate(true)
    requestAnimationFrame(() =>
      viewport.current
        ?.querySelector<HTMLButtonElement>('.it-fields button[aria-label^="Due date"]')
        ?.click(),
    )
  }
  async function erase() {
    if (deleting) return
    wait(true)
    fail('')
    try {
      await remove(item)
    } catch (err) {
      wait(false)
      fail((err as Error).message)
    }
  }
  const editor = async () => {
    if (await commit()) edit(item)
  }
  return (
    <div className="it-page">
      <IssueHeader
        {...{ draft, show, back, due }}
        edit={editor}
        project={project ? () => open(project) : undefined}
        add={begin}
        remove={async () => {
          if (await commit()) {
            fail('')
            ask(true)
          }
        }}
      />
      {error && (
        <Notice role="alert">
          <span>Unsaved changes. {error}</span>
          <Button variant="pill" onClick={() => void commit()}>
            Retry
          </Button>
          <Button variant="quiet" onClick={draft.discard}>
            Discard
          </Button>
        </Notice>
      )}
      <div
        className="scroll it-scroll"
        onScroll={(event) => {
          const root = event.currentTarget
          root.toggleAttribute('data-scrolled', root.scrollTop > 1)
          root.toggleAttribute('data-end', root.scrollTop + root.clientHeight >= root.scrollHeight - 2)
        }}
        ref={viewport}
        tabIndex={-1}
        aria-label={item.title}
      >
        <motion.div {...reveal} className="it-grid-page" data-compact={compact || undefined}>
          <div className="it-title">
            <InlineText
              heading
              label="Task title"
              placeholder="Task title"
              value={item.title}
              onChange={(title) => update({ title })}
              onCommit={draft.finish}
            />
          </div>
          <aside className="it-fields" aria-label="Properties">
            <TaskProperties layout={compact ? 'inline' : 'rail'} {...{ item, items, update, showDate }} />
            {item.focusDate && (
              <Button variant="quiet" onClick={editor}>
                Focus · {item.focusDate} {item.focusTime}
              </Button>
            )}
          </aside>
          <article className="it-main">
            <div className="it-clip">
              <div className="it-description">
                <Notes
                  label="Task description"
                  placeholder="Add description…"
                  {...{ item, items, today }}
                  onChange={(body) => update({ body })}
                  onCommit={draft.finish}
                />
              </div>
            </div>
            <IssueTools data={item} update={update}>
              {investigateIssue && (
                <Button variant="quiet" onClick={investigateIssue}>
                  <ScanSearch /> Investigate with AI
                </Button>
              )}
            </IssueTools>
            {isContributor && <TaskContext draft={draft} items={items} />}
            <div className="it-links">
              <MotionButton {...interactive} ref={addButton} className="it-add" onClick={begin}>
                <IssueIcon name="plus" />
                Add subtasks
              </MotionButton>
              {adding && (
                <SubIssue
                  parent={item}
                  {...{ items, save }}
                  close={() => {
                    add(false)
                    addButton.current?.focus({ preventScroll: true })
                  }}
                />
              )}
              {!!children.length && <EditableRecordList rows={children} {...list} />}
              {!!others.length && (
                <>
                  <h3>
                    Related <small>{others.length}</small>
                  </h3>
                  <EditableRecordList rows={others} {...list} />
                </>
              )}
            </div>
            <Activity {...draft} issue />
          </article>
        </motion.div>
      </div>
      {confirm && (
        <ConfirmDialog
          title="Delete task?"
          action="Delete"
          pendingLabel="Deleting…"
          pending={deleting}
          error={failure}
          onConfirm={() => void erase()}
          onCancel={() => ask(false)}
        >
          Delete <strong>{item.title}</strong>? This can’t be undone.
        </ConfirmDialog>
      )}
    </div>
  )
}
