import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { memberPath } from './memberRoutes'
import { useState } from 'react'
import { CalendarPlus, ChevronRight, Sprout } from 'lucide-react'
import { Button, Panel, Select } from '../../design-system/primitives'
import { clock } from '../../design-system/home/schedule'
import { shortDate } from '../../collections/labels'
import { useRecordRows } from '../../collections/useRecordRows'
import type { Drafts } from '../../editor/drafts'
import type { SummaryProps } from '../contracts'
import type { RecordItem } from '../../workspace'
import { endTime, prepareConversation } from './domain'
import { newSession, type ConversationRow } from './conversations'
import { readAgenda } from './meetingNotes'
import { Session } from './Session'
import { FollowUps } from './FollowUps'

type Props = SummaryProps & { row: ConversationRow; now: Date; drafts: Drafts }

export function Conversation({ row, items, now, today, open, create, drafts, edit, go }: Props) {
  const { person, upcoming, history, next } = row
  const [chosen, choose] = useState('')
  const meeting = upcoming.find((m) => m.id === chosen) ?? next
  const {
    followUps: actions,
    growth: goals,
    responsibilities,
    previous,
  } = prepareConversation(items, person.id, now)
  const growth = [...responsibilities, ...goals]
  const rowProps = useRecordRows()
  const when = (m: RecordItem) => shortDate(m.start, today) + ' · ' + m.time + ' – ' + clock(endTime(m))
  const sourceId = meeting?.id ?? previous?.id
  const linked = { people: [person.id], sourceId }
  const followUps = (
    <FollowUps
      actions={actions}
      {...{ today, open, drafts }}
      add={sourceId ? () => create('issue', linked) : undefined}
    />
  )
  return (
    <>
      <div className="line mp-session">
        {person.kind === 'stakeholder' && <h2>1:1s</h2>}
        <div className="line end">
          {person.kind === 'person' && (
            <Button variant="quiet" onClick={() => go(memberPath(person.id, 'Insights'))}>
              Prepare with evidence
            </Button>
          )}
          {person.kind === 'person' && (
            <Button
              variant="quiet"
              onClick={() => create('growth', { ...linked, category: 'Feedback', start: today })}
            >
              <Sprout /> Growth note
            </Button>
          )}
          {meeting && (
            <Button variant="quiet" onClick={() => create('meeting', newSession(items, person, now))}>
              <CalendarPlus /> New 1:1
            </Button>
          )}
        </div>
      </div>
      {meeting ? (
        <Session
          items={items}
          today={today}
          key={meeting.id}
          draft={drafts.forRecord(meeting)}
          {...{ growth, followUps, edit, open }}
        >
          {upcoming.length > 1 ? (
            <Select<string>
              label="Meeting"
              value={meeting.id}
              onChange={choose}
              options={upcoming.map((m) => ({
                value: m.id,
                label: when(m),
                icon: <TwoToneIcon {...workspaceGlyphs.calendar} size="auto" />,
              }))}
            />
          ) : (
            <span className="line oo-time">
              <TwoToneIcon {...workspaceGlyphs.calendar} size="auto" />
              {when(meeting)}
            </span>
          )}
        </Session>
      ) : (
        <>
          <div className="line oo-when">
            <span className="line oo-time">
              <TwoToneIcon {...workspaceGlyphs.calendar} size="auto" />
              No upcoming 1:1
            </span>
            <Button
              variant="pill"
              className="end"
              onClick={() => create('meeting', newSession(items, person, now))}
            >
              <CalendarPlus /> Schedule 1:1
            </Button>
          </div>
          {growth.length > 0 && (
            <Panel className="oo-section">
              <h2>For discussion</h2>
              {growth.map((g) => (
                <Button key={g.id} className="line oo-row" {...rowProps(g)} onClick={() => open(g)}>
                  <TwoToneIcon {...workspaceGlyphs.growth} size="auto" />
                  {g.title}
                </Button>
              ))}
            </Panel>
          )}
          {followUps}
        </>
      )}
      <Panel className="oo-section" data-record-group>
        <h2 className="line">
          <TwoToneIcon {...workspaceGlyphs.resume} size="auto" />
          Previous conversations <small>{history.length}</small>
        </h2>
        {!history.length && <small>No previous conversations</small>}
        {history.map((m) => (
          <Button key={m.id} className="line oo-row" {...rowProps(m)} onClick={() => open(m)}>
            <span>
              {shortDate(m.start, today)} · {m.time}
            </span>
            <small className="clip">{readAgenda(m.body).notes || m.title}</small>
            {m.status !== 'Completed' && <small className="end">{m.status}</small>}
            <ChevronRight className="end" />
          </Button>
        ))}
      </Panel>
    </>
  )
}
