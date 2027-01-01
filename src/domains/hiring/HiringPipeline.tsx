import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { offerSummary } from './offers'
import { useState } from 'react'
import { Layers, SlidersHorizontal, ArrowRight, CheckCheck, UserSearch, ChevronRight } from 'lucide-react'
import { KanbanBoard } from '../../design-system/KanbanBoard'
import { Button, Initials, Notice, Switcher, Tooltip, notifyTask } from '../../design-system/primitives'
import { active, current, move, type Candidate, type Position } from './model'
import type { Setting } from './PipelineSettings'
import { rulesFor } from './screening'
import { roundSession, scoreText } from './interviewReview'
import { cvStatus } from './pipeline'
import { days, type Session } from './queries'
import { shortDate, type Open } from './Tables'
import { boardTarget, boards, inRound, lanes, nextStage, roundHint, type Board } from './board'
import { MoveCandidateDialog } from './MoveCandidateDialog'
import './board.css'

type Props = {
  pool: boolean
  configure: (stage: Setting) => void
  source?: () => void
  rows: Candidate[]
  positions: Position[]
  open: Open
  today: string
  position?: Position
  sessions: Session[]
  save: (r: Candidate) => Promise<void>
}
export const stageIcons = {
  Screening: workspaceGlyphs.phone,
  Technical: workspaceGlyphs.code,
  'System design': workspaceGlyphs.infrastructure,
  Behavioral: workspaceGlyphs.conversation,
}
const icons = {
  Sourced: workspaceGlyphs.candidate,
  'CV screening': workspaceGlyphs.file,
  Interviews: workspaceGlyphs.conversation,
  ...stageIcons,
  Offer: workspaceGlyphs.mail,
  Hired: workspaceGlyphs.delegation,
  Rejected: workspaceGlyphs.offboarding,
  Withdrawn: workspaceGlyphs.withdrawn,
  'Offer declined': workspaceGlyphs.declined,
}

export function HiringPipeline({
  pool,
  configure,
  source,
  rows,
  positions,
  open,
  today,
  position,
  sessions,
  save,
}: Props) {
  const [view, show] = useState<Board>('Active')
  const [movingId, selectMove] = useState<string>()
  const moving = movingId ? rows.find((r) => r.id === movingId && active(r)) : undefined
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const jobs = new Map(positions.map((p) => [p.id, p]))
  const columns = lanes(view, rows, position)
  const total = columns.reduce((n, col) => n + col.rows.length, 0)
  const scope = position ? [position] : positions
  const ruleCount = scope.reduce((n, p) => n + rulesFor(p).rules.length, 0)
  function header(label: keyof typeof icons) {
    if (label === 'Sourced' && source)
      return (
        <Tooltip
          className="end hi-stage-action"
          aria-label="Source candidates"
          hint="Source candidates"
          onClick={source}
        >
          <UserSearch />
        </Tooltip>
      )
    if (pool) return
    if (label === 'CV screening' || label === 'Interviews') {
      const hint =
        label === 'Interviews'
          ? roundHint(scope)
          : !scope.length
            ? 'Create a position to define CV rules'
            : ruleCount +
              (ruleCount === 1 ? ' rule' : ' rules') +
              (scope.length > 1 ? ' across ' + scope.length + ' positions' : ' for ' + scope[0].title)
      return (
        <Tooltip
          className="end hi-stage-action"
          aria-label={
            (label === 'Interviews' ? 'Manage interview rounds · ' : 'CV screening rules · ') + hint
          }
          aria-haspopup="dialog"
          hint={hint}
          onClick={() => configure(label)}
        >
          <Layers />
        </Tooltip>
      )
    }
    if (label in stageIcons && scope.length)
      return (
        <Tooltip
          className="end hi-stage-action"
          aria-label={label + ' settings'}
          aria-haspopup="dialog"
          hint={'Edit ' + label + ' interview'}
          onClick={() => configure(label as Setting)}
        >
          <SlidersHorizontal />
        </Tooltip>
      )
  }
  async function drop(id: string, to: number) {
    const row = rows.find((r) => r.id === id)
    if (!row || pending || view === 'Closed') return
    wait(true)
    fail('')
    try {
      const stage = boardTarget(columns[to].label, jobs.get(row.candidate.positionId))
      const updated = move(row, stage, today)
      await notifyTask(save(updated), {
        loading: 'Moving candidate…',
        success: row.title + ' moved to ' + stage,
        error: 'Could not move candidate',
      })
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <div className="line hi-tools">
        <h2>Hiring pipeline</h2>
        <small>
          {total} {total === 1 ? 'candidate' : 'candidates'}
        </small>
        <div className="end">
          <Switcher fit label="Board view" options={boards} value={view} onChange={show} />
        </div>
      </div>
      {error && <Notice role="alert">{error}</Notice>}
      <KanbanBoard
        label="Candidate board"
        busy={pending}
        onMove={view === 'Closed' ? undefined : drop}
        columns={columns.map(({ label, rows }) => {
          return {
            label,
            icon: <TwoToneIcon {...icons[label]} size="auto" />,
            action: header(label),
            items: rows.map((r) => {
              const c = r.candidate,
                job = jobs.get(c.positionId),
                { stage, day } = current(r)
              const live = active(r)
              const interview = inRound(stage)
              const next = nextStage(r, job)
              const booked = interview
                ? roundSession(sessions.filter((s) => s.person.id === r.id && s.interview.round === stage))
                : undefined
              const review = booked?.interview.review
              const reviewRound = () => open(r, 'Interviews', booked?.index)
              const status = cvStatus(r, job)
              const age = days(day, today)
              return {
                id: r.id,
                label: r.title,
                content: (
                  <div className="hi-card">
                    <div className="line hi-card-title">
                      <Button className="line" aria-label={r.title} onClick={() => open(r)}>
                        <Initials name={r.title} />
                        <span>
                          {r.title}
                          <small>{job?.title || 'Talent pool'}</small>
                        </span>
                      </Button>
                      {live && (
                        <Tooltip
                          className="end hi-move"
                          aria-label={'Move ' + r.title}
                          hint={next ? 'Move to ' + next : 'Review offer decision'}
                          onClick={() => selectMove(r.id)}
                        >
                          <ArrowRight />
                        </Tooltip>
                      )}
                    </div>
                    <div className="line hi-card-meta">
                      <Button onClick={() => open(r, 'Profile')}>{c.source}</Button>
                      <Button className="end line" onClick={() => open(r, 'Profile')}>
                        <TwoToneIcon {...workspaceGlyphs.time} size="auto" />
                        {live ? (age ? age + 'd in stage' : 'Today') : shortDate(day)}
                      </Button>
                    </div>
                    {live ? (
                      <Button
                        className={interview ? 'hi-card-action hi-interview-action' : 'hi-card-action line'}
                        aria-haspopup={interview ? 'dialog' : undefined}
                        onClick={() =>
                          interview
                            ? reviewRound()
                            : stage === 'Offer'
                              ? open(r, 'Profile')
                              : open(r, 'CV screening')
                        }
                      >
                        {interview ? (
                          <>
                            <span className="line">
                              <TwoToneIcon {...workspaceGlyphs.calendar} size="auto" />
                              {stage}
                              <small data-due={booked?.status === 'Feedback due'}>
                                {review
                                  ? scoreText(review)
                                  : booked?.status === 'Feedback due'
                                    ? 'Feedback due'
                                    : booked
                                      ? shortDate(booked.interview.day)
                                      : 'Schedule'}
                              </small>
                            </span>
                            {booked && (
                              <small className="line">
                                <span>{booked.interview.interviewer}</span>
                                <ChevronRight />
                              </small>
                            )}
                          </>
                        ) : stage === 'Offer' ? (
                          <>
                            <TwoToneIcon {...workspaceGlyphs.mail} size="auto" />
                            Review offer
                            <small className="end">{offerSummary(c).status}</small>
                          </>
                        ) : (
                          <>
                            <TwoToneIcon {...workspaceGlyphs.file} size="auto" />
                            {status === 'Awaiting CV'
                              ? 'Screen CV'
                              : status === 'No role'
                                ? 'Assign position'
                                : status}
                            <ChevronRight className="end" />
                          </>
                        )}
                      </Button>
                    ) : (
                      <Button className="hi-card-action line" onClick={() => open(r, 'Profile')}>
                        <CheckCheck />
                        {c.reason || 'View hire'}
                      </Button>
                    )}
                    {live && c.next && (
                      <Button className="line hi-card-next" onClick={() => open(r, 'Follow-up')}>
                        <span>{c.next}</span>
                        {c.followUp && (
                          <small className="end" data-due={c.followUp <= today}>
                            {shortDate(c.followUp)}
                          </small>
                        )}
                      </Button>
                    )}
                  </div>
                ),
              }
            }),
          }
        })}
      />
      {moving && (
        <MoveCandidateDialog
          row={moving}
          position={jobs.get(moving.candidate.positionId)}
          hasUpcoming={sessions.some((s) => s.person.id === moving.id && s.status === 'Upcoming')}
          today={today}
          save={save}
          close={() => selectMove(undefined)}
          review={(section) => {
            selectMove(undefined)
            open(moving, section)
          }}
        />
      )}
    </>
  )
}
