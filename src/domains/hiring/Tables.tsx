import { Plus, Search } from 'lucide-react'
import { Button, DataTable, EmptyState, Initials, Pill } from '../../design-system/primitives'
import { parseDay } from '../../design-system/dates'
import { current, active, type Candidate, type Position } from './model'
import { CandidateCv } from './CandidateCv'
import { sampleDocument } from './sample'
import { rulesFor } from './screening'
import { scoreText } from './interviewReview'
import { capacity, days, type Session } from './queries'
import type { Section } from './Dialogs'
export type Open = (row: Position | Candidate, tab?: Section, interview?: number) => void
export const shortDate = (value: string) =>
  parseDay(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
function Name({ row, open }: { row: Candidate; open: Open }) {
  return (
    <Button className="line hi-name" onClick={() => open(row)}>
      <Initials name={row.title} />
      {row.title}
    </Button>
  )
}
export function CandidateTable({
  examples,
  rows,
  positions,
  open,
  today,
}: {
  examples?: boolean
  rows: Candidate[]
  positions: Position[]
  open: Open
  today: string
}) {
  if (!rows.length) return <EmptyState>No candidates in this view.</EmptyState>
  return (
    <DataTable label="Candidates" columns={['Candidate', 'Stage', 'Next action', 'CV']}>
      {rows.map((r) => {
        const c = r.candidate,
          p = positions.find((p) => p.id === c.positionId)
        return (
          <tr key={r.id}>
            <th scope="row">
              <Name row={r} open={open} />
              <small className="hi-list-position">{p?.title || 'Talent pool'}</small>
            </th>
            <td data-label="Stage">
              <Button onClick={() => open(r, 'Profile')}>
                <Pill tone={active(r) ? 'accent' : c.memberId ? 'positive' : 'neutral'}>
                  {current(r).stage}
                </Pill>
                {active(r) && <small>{days(current(r).day, today)}d in stage</small>}
              </Button>
            </td>
            <td data-label="Next action">
              <Button onClick={() => open(r, active(r) ? 'Follow-up' : 'Profile')}>
                {active(r) ? c.next || 'Set next action' : c.reason || 'View hire'}
                {c.followUp && <small data-due={c.followUp <= today}>{shortDate(c.followUp)}</small>}
              </Button>
            </td>
            <td data-label="CV">
              <CandidateCv
                row={r}
                position={p}
                exampleCv={examples ? sampleDocument(r) : undefined}
                add={() => open(r, 'Add CV')}
              />
            </td>
          </tr>
        )
      })}
    </DataTable>
  )
}
export function PositionTable({
  positions,
  candidates,
  open,
  add,
  browse,
  sourceFor,
  rules,
}: {
  positions: Position[]
  candidates: Candidate[]
  open: Open
  add: (id: string) => void
  browse: (id: string) => void
  sourceFor: (p: Position) => void
  rules: (p: Position) => void
}) {
  if (!positions.length) return <EmptyState>Open a position to start matching candidates.</EmptyState>
  return (
    <DataTable label="Positions" columns={['Position', 'Status', 'Seats filled', 'Pipeline', 'Sourcing']}>
      {positions.map((p) => {
        const info = capacity(p, candidates)
        return (
          <tr key={p.id}>
            <th scope="row">
              <Button onClick={() => open(p)}>
                {p.title}
                <small>{p.position.skills}</small>
              </Button>
              <Button className="hi-cv-open" onClick={() => rules(p)}>
                CV rules
                {rulesFor(p).method !== 'manual' ? ' · Auto AI' : ''}
              </Button>
            </th>
            <td data-label="Status">
              <Pill tone={info.available ? 'positive' : 'neutral'}>
                {info.remaining ? p.position.state : 'Filled'}
              </Pill>
            </td>
            <td data-label="Seats filled">
              {info.hired} / {p.position.seats}
            </td>
            <td data-label="Pipeline">
              <Button onClick={() => browse(p.id)}>{info.active} active</Button>
            </td>
            <td data-label="Sourcing">
              <div className="line hi-tools">
                <Button variant="pill" disabled={!info.available} onClick={() => sourceFor(p)}>
                  <Search />
                  Source
                </Button>
                <Button variant="pill" disabled={!info.available} onClick={() => add(p.id)}>
                  <Plus />
                  Add candidate
                </Button>
              </div>
            </td>
          </tr>
        )
      })}
    </DataTable>
  )
}
export function InterviewTable({ rows, open }: { rows: Session[]; open: Open }) {
  if (!rows.length) return <EmptyState>Schedule an interview from a candidate’s Interviews tab.</EmptyState>
  return (
    <DataTable label="Interviews" columns={['Candidate', 'Round', 'Interviewer', 'When', 'Scorecard']}>
      {rows.map(({ person: r, index, interview: i, status }) => (
        <tr key={r.id + ':' + index}>
          <th scope="row">
            <Name row={r} open={open} />
          </th>
          <td data-label="Round">{i.round}</td>
          <td data-label="Interviewer">{i.interviewer}</td>
          <td data-label="When">
            {shortDate(i.day)} · {i.time}
            <small>{i.minutes} min</small>
          </td>
          <td data-label="Scorecard">
            <Button onClick={() => open(r, 'Interviews', index)}>
              <Pill
                tone={
                  i.review
                    ? ['Strong yes', 'Yes'].includes(i.review.recommendation)
                      ? 'positive'
                      : 'neutral'
                    : status === 'Feedback due'
                      ? 'warning'
                      : 'neutral'
                }
              >
                {i.review ? scoreText(i.review) : status}
              </Pill>
            </Button>
          </td>
        </tr>
      ))}
    </DataTable>
  )
}
