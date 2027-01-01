import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useSaveStatus } from '../../design-system/useSaveStatus'
import type { ReactNode } from 'react'
import { Check, Pencil } from 'lucide-react'
import { Notes } from '../../editor/Notes'
import { Button, Panel } from '../../design-system/primitives'
import type { Draft } from '../../editor/drafts'
import type { RecordItem } from '../../workspace'
import type { SummaryProps } from '../contracts'
import { meetingBody, readAgenda } from './meetingNotes'
import { Agenda } from './Agenda'

type Props = Pick<SummaryProps, 'edit' | 'open' | 'items' | 'today'> & {
  draft: Draft
  growth: RecordItem[]
  children: ReactNode
  followUps: ReactNode
}

export function Session({ draft, items, today, growth, children, followUps, edit, open }: Props) {
  const { item, update, commit, error } = draft
  const saveStatus = useSaveStatus(draft.persisting)
  const { topics, notes } = readAgenda(item.body)
  const change = (body: string) => update({ body })
  const completing = item.status === 'Completed'
  async function editMeeting() {
    if (await commit()) edit(item)
  }
  function complete() {
    update({ status: 'Completed' })
    void commit()
  }
  return (
    <>
      <div className="line oo-when">
        {children}
        <Button variant="quiet" className="end" disabled={completing || !!error} onClick={editMeeting}>
          <Pencil /> Edit meeting
        </Button>
      </div>
      <Agenda
        topics={topics}
        growth={growth}
        open={open}
        onChange={(list) => change(meetingBody(list, notes))}
      />
      {followUps}
      <Panel className="oo-section">
        <div className="line">
          <h2 className="line">
            <TwoToneIcon {...workspaceGlyphs.reports} size="auto" />
            Meeting notes
          </h2>
          <small role="status" className="end oo-save">
            {error ? 'Unsaved' : saveStatus}
          </small>
        </div>
        <Notes
          {...{ item, items, today }}
          label="Meeting notes"
          placeholder="Capture feedback, decisions and next steps…"
          onChange={change}
          onCommit={draft.finish}
        />
        {error ? (
          <div role="alert" className="line">
            {error}
            <Button variant="pill" onClick={() => void commit()}>
              Retry
            </Button>
            <Button variant="quiet" onClick={draft.discard}>
              Discard changes
            </Button>
          </div>
        ) : (
          <div className="line">
            <Button className="end" variant="pill" disabled={completing} onClick={complete}>
              <Check />
              Complete 1:1
            </Button>
          </div>
        )}
      </Panel>
    </>
  )
}
