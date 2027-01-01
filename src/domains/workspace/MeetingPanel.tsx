import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { captureSave } from '../../design-system/primitives/inlineEdit'
import { useSaveStatus } from '../../design-system/useSaveStatus'
import { PublishButton } from './Publish'
import { useState, useRef } from 'react'
import {
  EventDetailPanel,
  type CalendarEntry,
  MeetingNotes,
  MeetingPreparation,
  ActionItemList,
  MeetingHistory,
  ConfirmDialog,
  Select,
  Button,
} from '../../design-system'
import type { RecordItem } from '../../workspace'
import { contextRecord, initialDraft, followUp, previousMeetings } from './eventModel'
import { writingTemplates } from '../../editor/templates'
import { routeFor, pages } from '../../shell/navigation'

type Props = {
  event: CalendarEntry
  events: CalendarEntry[]
  items: RecordItem[]
  close: () => void
  inspect: (id: string) => void
  edit: (r: RecordItem) => void
  open: (r: RecordItem) => void
  save: (r: RecordItem) => Promise<void>
}
export function MeetingPanel({ event, events, items, close, inspect, edit, open, save }: Props) {
  const row = items.find((i) => i.id === event.contextId)
  const [draft, set] = useState(() => initialDraft(row))
  const [baseline, mark] = useState(() => initialDraft(row))
  const [pending, wait] = useState(false)
  const saveStatus = useSaveStatus(pending)
  const [error, fail] = useState('')
  const lock = useRef(false)
  const [discard, ask] = useState<(() => void) | null>(null)
  const dirty = JSON.stringify(baseline) !== JSON.stringify(draft)
  const projects = items.filter((i) => i.kind === 'project')
  const tasks = items.filter(
    (i) =>
      !!event.contextId && i.kind === 'issue' && i.sourceId === event.contextId && i.status !== 'Canceled',
  )
  const previous = previousMeetings(event, events)
  function leave(action: () => void) {
    if (lock.current) return
    if (!dirty) action()
    else ask(() => action)
  }
  async function perform(action: () => Promise<void>) {
    if (lock.current) throw Error('Already saving')
    lock.current = true
    wait(true)
    fail('')
    try {
      await action()
    } catch (e) {
      fail((e as Error).message)
      throw e
    } finally {
      lock.current = false
      wait(false)
    }
  }
  async function commit() {
    const context = contextRecord(event, row, draft)
    if (dirty || !row) {
      await save(context)
      mark(draft)
    }
    return context
  }
  function submit() {
    void perform(async () => {
      await commit()
    }).catch(() => {})
  }
  return (
    <>
      <EventDetailPanel
        event={event}
        busy={pending}
        onClose={() => leave(close)}
        edit={
          row && !event.readOnly
            ? () =>
                leave(() => {
                  close()
                  edit(row)
                })
            : undefined
        }
        footer={
          <>
            {error ? (
              <span className="ev-error" role="alert">
                {error}
              </span>
            ) : (
              <small className="line ev-private" role="status">
                <TwoToneIcon {...workspaceGlyphs.lock} size="auto" />
                {saveStatus || (dirty ? 'Unsaved changes' : 'Notes saved locally')}
              </small>
            )}
            {row && !event.readOnly && <PublishButton item={row} disabled={dirty || pending} />}
            <Button variant="primary" disabled={!dirty || pending} onClick={submit}>
              Save changes
            </Button>
          </>
        }
      >
        <div
          inert={pending}
          onKeyDownCapture={(event) =>
            captureSave(event, () => {
              if (dirty) submit()
            })
          }
        >
          <div className="line ev-project">
            <TwoToneIcon {...workspaceGlyphs.projects} size={16} />
            Project
            <Select
              label="Project"
              options={[
                { value: '', label: 'No project' },
                ...projects.map((p) => ({ value: p.id, label: p.title })),
              ]}
              value={draft.projectId}
              onChange={(projectId) => set({ ...draft, projectId })}
            />
          </div>
          <MeetingPreparation topics={draft.topics} change={(topics) => set({ ...draft, topics })} />
          <MeetingNotes
            value={draft.notes}
            onChange={(notes) => set((prev) => ({ ...prev, notes }))}
            disabled={pending}
            templates={writingTemplates}
            mentions={items
              .filter((i) => i.id !== row?.id && ['project', 'person', 'document', 'issue'].includes(i.kind))
              .map((i) => ({ label: i.title, kind: i.kind, href: '#/' + routeFor(i, pages[0]) }))}
          />
          <ActionItemList
            disabled={pending}
            rows={tasks.map((t) => ({ ...t, done: t.status === 'Completed' }))}
            add={(title) =>
              perform(async () => {
                const context = await commit()
                await save(followUp(title, context))
              })
            }
            toggle={(id) => {
              const task = tasks.find((t) => t.id === id)!
              void perform(() =>
                save({ ...task, status: task.status === 'Completed' ? 'Planned' : 'Completed' }),
              ).catch(() => {})
            }}
            open={(id) =>
              leave(() => {
                close()
                open(tasks.find((t) => t.id === id)!)
              })
            }
          />
          <MeetingHistory
            events={previous}
            open={(id) => leave(() => inspect(id))}
            empty={event.series ? <small>No earlier meetings in this calendar range.</small> : null}
          />
        </div>
      </EventDetailPanel>
      {discard && (
        <ConfirmDialog
          title="Discard changes?"
          action="Discard"
          cancel="Keep editing"
          onCancel={() => ask(null)}
          onConfirm={() => {
            ask(null)
            discard()
          }}
        >
          Your unsaved preparation, notes and project selection will be lost.
        </ConfirmDialog>
      )}
    </>
  )
}
