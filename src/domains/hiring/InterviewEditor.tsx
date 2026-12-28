import { moveDay } from '../../design-system/dates'
import { ArrowRight, Ellipsis, Plus } from 'lucide-react'
import { Button, Disclosure, Dropdown, Panel } from '../../design-system/primitives'
import { active, type Candidate, type CandidateData, type Interview, type RoundSettings } from './model'
import type { interviewSummary } from './interviewReview'
import { RoundFeedback } from './RoundFeedback'
import './interviews.css'

type Summary = ReturnType<typeof interviewSummary>
type Group = Summary['groups'][number]
export type InterviewActions = {
  next: Interview['round'] | 'Offer'
  advance: (form: HTMLFormElement) => void
  reject: (form: HTMLFormElement) => void
}
type Props = {
  originalCount: number
  interview?: number
  row: Candidate
  today: string
  now: Date
  change: (patch: Partial<CandidateData>) => void
  group: Group
  actions?: InterviewActions
}
export function InterviewEditor({
  originalCount,
  interview,
  row,
  today,
  now,
  change,
  group,
  actions,
}: Props) {
  const { setting, entries } = group
  const list = row.candidate.interviews
  const drafts = list.length - originalCount
  const focus = interview === undefined ? undefined : interview + drafts
  function add({ round, interviewer, minutes }: RoundSettings) {
    change({
      interviews: [
        { round, day: moveDay(today, 1), time: '10:00', interviewer, minutes, canceled: false },
        ...list,
      ],
    })
  }

  return (
    <div className="hi-interviews hi-round-content hi-steps">
      {group.count === 0 && (
        <small>
          {setting.interviewer || 'Interviewer unassigned'} · {setting.minutes} minutes
        </small>
      )}
      {setting.focus && <small>Round focus · {setting.focus}</small>}
      <RoundFeedback
        {...{ entries, row, now, drafts, focus }}
        change={(interviews) => change({ interviews })}
      >
        {active(row) && !setting.disabled && !group.complete && (
          <Button variant="quiet" disabled={list.length >= 200} onClick={() => add(setting)}>
            <Plus />
            {entries.length ? 'Schedule another interview' : 'Schedule ' + setting.round}
          </Button>
        )}
        {setting.disabled && <small>This round is skipped for new interviews.</small>}
        {actions && row.candidate.screening && (
          <Disclosure label="CV interview questions">
            <div className="hi-steps">
              {row.candidate.screening.findings.map((f, i) => (
                <Panel key={i} className="hi-record">
                  <small>
                    {f.requirement} · {f.reviewer?.decision ?? 'Pending'}
                  </small>
                  <p>{f.question}</p>
                  {f.reviewer?.note && <small>{f.reviewer.note}</small>}
                </Panel>
              ))}
            </div>
          </Disclosure>
        )}
        {active(row) && !setting.disabled && group.complete && (
          <Dropdown
            className="quiet hi-round-more"
            align="end"
            label={'More actions for ' + setting.round}
            trigger={<Ellipsis aria-hidden />}
            options={[
              {
                value: 'schedule',
                label: 'Schedule another interview',
                icon: <Plus aria-hidden />,
                disabled: list.length >= 200,
              },
            ]}
            onSelect={() => add(setting)}
          />
        )}
      </RoundFeedback>
      {actions && (
        <div className="line hi-tools hi-summary-actions">
          <Button variant="pill" className="hi-reject" onClick={(e) => actions.reject(e.currentTarget.form!)}>
            Reject
          </Button>
          <Button variant="primary" className="end" onClick={(e) => actions.advance(e.currentTarget.form!)}>
            Advance to {actions.next}
            <ArrowRight />
          </Button>
        </div>
      )}
    </div>
  )
}
