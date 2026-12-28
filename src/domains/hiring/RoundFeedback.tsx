import { Fragment, useId, useState, type ReactNode } from 'react'
import { ChevronRight, Columns3 } from 'lucide-react'
import { Button, Collapse, DataTable, Initials, ProgressBar } from '../../design-system/primitives'
import { compareRatings, completeScorecard } from './interviewReview'
import { Recommendation } from './Recommendation'
import { InterviewSession } from './InterviewSession'
import type { Candidate, Interview } from './model'
import type { Session } from './queries'
import './round-feedback.css'

type Props = {
  children: ReactNode
  entries: Session[]
  row: Candidate
  now: Date
  drafts: number
  focus?: number
  change: (next: Interview[]) => void
}
export function RoundFeedback({ entries, row, now, drafts, focus, change, children }: Props) {
  const id = useId()
  const cards = entries.flatMap(({ index, interview }) =>
    interview.review?.at && !interview.canceled ? [{ index, interview, review: interview.review }] : [],
  )
  const { rows, disputed } = compareRatings(cards.map((c) => c.review))
  const [selected, select] = useState<string | null>()
  const [detail, show] = useState<number>()
  const expanded = selected === undefined ? disputed : selected
  const [compare, toggleCompare] = useState(false)
  const names = cards.map(({ interview }, i) => {
    const name = interview.interviewer
    return cards.some((c, j) => i !== j && c.interview.interviewer === name)
      ? name + ' (' + (i + 1) + ')'
      : name
  })
  const shortNames = names.map((name) => {
    const first = name.trim().split(/\s+/)[0]
    return names.filter((n) => n.trim().split(/\s+/)[0] === first).length === 1 ? first : name
  })
  const sessions = entries
    .slice()
    .sort(
      (a, b) =>
        Number(a.index >= drafts) - Number(b.index >= drafts) ||
        Number(b.index === focus) - Number(a.index === focus) ||
        a.index - b.index,
    )
  return (
    <div className="hi-round-feedback">
      {sessions.map(({ index, interview }) => {
        const key = index - drafts
        const review = interview.review
        const saved = !!review?.at && completeScorecard(review)
        const open = !saved || key === detail
        return (
          <div key={key} className="hi-session-wrap">
            {saved && (
              <Button
                className="hi-reviewer"
                aria-label={interview.interviewer + ' scorecard, ' + review.recommendation}
                aria-expanded={open}
                onClick={() => show(open ? undefined : key)}
              >
                <Initials name={interview.interviewer} />
                <strong>{interview.interviewer}</strong>
                <span className="hi-grade">
                  {review.score}/5 <Recommendation vote={review.recommendation} />
                </span>
                <ChevronRight className="hi-chevron" aria-hidden />
                <span className="hi-feedback-text">{review.feedback}</span>
              </Button>
            )}
            <Collapse open={open} preserve>
              <fieldset disabled={!open}>
                <InterviewSession {...{ row, index, now, change }} draft={index < drafts} />
              </fieldset>
            </Collapse>
          </div>
        )
      })}
      <div className="hi-round-tools">
        {rows.length > 0 && (
          <Button
            variant="quiet"
            aria-expanded={compare}
            aria-controls={id + 'ratings'}
            onClick={() => toggleCompare(!compare)}
          >
            <Columns3 aria-hidden />
            {cards.length > 1 ? 'Compare scores' : 'View ratings'}
            <ChevronRight className="hi-chevron" aria-hidden />
          </Button>
        )}
        {children}
      </div>
      {rows.length > 0 && (
        <Collapse id={id + 'ratings'} open={compare}>
          <div className="hi-comparison">
            <div style={{ minWidth: cards.length > 2 ? (cards.length + 1) * 130 : undefined }}>
              <DataTable matrix label="Interview ratings" columns={['Criteria', ...names]}>
                {rows.map(({ key, criterion, ratings }, i) => {
                  const open = expanded === key
                  const toggle = () => select(open ? null : key)
                  return (
                    <Fragment key={key}>
                      <tr className="hi-criterion" data-open={open} onClick={toggle}>
                        <th scope="row">
                          <Button
                            aria-expanded={open}
                            aria-controls={id + i}
                            onClick={(e) => {
                              e.stopPropagation()
                              toggle()
                            }}
                          >
                            {criterion}
                            <ChevronRight className="hi-chevron" aria-hidden />
                          </Button>
                        </th>
                        {ratings.map((r, j) => (
                          <td key={j}>
                            {r ? (
                              <div className="line hi-rating">
                                <ProgressBar
                                  role="meter"
                                  steps={5}
                                  label={names[j] + ' · ' + criterion}
                                  value={r.score * 20}
                                  valueText={r.score + ' out of 5'}
                                />
                                <span>{r.score}/5</span>
                              </div>
                            ) : (
                              <small>Not rated</small>
                            )}
                          </td>
                        ))}
                      </tr>
                      <tr aria-hidden={!open} id={id + i}>
                        <td className="hi-evidence" colSpan={cards.length + 1}>
                          <Collapse open={open}>
                            <div className="hi-observations">
                              {ratings.map((r, j) => (
                                <p key={j}>
                                  <strong>{shortNames[j]}</strong> ·{' '}
                                  {r ? r.note.trim() || 'No observation recorded.' : 'Not rated'}
                                </p>
                              ))}
                            </div>
                          </Collapse>
                        </td>
                      </tr>
                    </Fragment>
                  )
                })}
              </DataTable>
            </div>
          </div>
        </Collapse>
      )}
    </div>
  )
}
