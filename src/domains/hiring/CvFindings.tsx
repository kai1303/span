import { useId, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Button, Collapse, Dropdown, Field, TextArea, Pill, Notice } from '../../design-system/primitives'
import { rulesFor, stale, type Screening, type Plan } from './screening'
import type { Position } from './model'
import { ScreeningDecision, ScreeningSummary, type ScreeningActions } from './ScreeningSummary'

type Finding = Screening['findings'][number]
const options = [
  { value: 'Confirmed', label: 'Yes' },
  { value: 'Follow up', label: 'No' },
  { value: 'Pending', label: 'Pending' },
] as const

function FindingRow({
  finding,
  rule,
  update,
}: {
  finding: Finding
  rule?: Plan['rules'][number]
  update: (patch: Partial<Finding>) => void
}) {
  const id = useId()
  const [open, expand] = useState(false)
  const { requirement, excerpt, question } = finding
  const reviewer = finding.reviewer ?? { decision: 'Pending', note: '' }
  const answer = options.find((o) => o.value === reviewer.decision)!.label
  const tone = answer === 'Yes' ? 'positive' : answer === 'No' ? 'negative' : 'neutral'
  return (
    <li>
      <div className="hi-finding-row">
        <Button
          className="hi-finding-toggle"
          aria-controls={id}
          aria-expanded={open}
          onClick={() => expand(!open)}
        >
          <ChevronRight className="hi-chevron" aria-hidden />
          <span>{requirement}</span>
          {rule && <small>{rule.priority}</small>}
        </Button>
        <Dropdown
          label={requirement + ' review, ' + answer}
          align="end"
          className="hi-vote hi-screen-vote"
          trigger={
            <Pill tone={tone}>
              {answer}
              <ChevronDown aria-hidden />
            </Pill>
          }
          options={options}
          onSelect={(decision) => update({ reviewer: { ...reviewer, decision } })}
        />
      </div>
      <Collapse open={open} id={id}>
        <div className="hi-finding-body">
          {rule?.detail && <small>{rule.detail}</small>}
          <div>
            <div className="line hi-tools">
              <small>CV evidence</small>
              {excerpt && (
                <Button
                  variant="quiet"
                  className="end"
                  aria-label={'Remove excerpt for ' + requirement}
                  onClick={() => update({ excerpt: '', reviewer: { ...reviewer, decision: 'Pending' } })}
                >
                  Remove excerpt
                </Button>
              )}
            </div>
            {excerpt ? (
              <blockquote>{excerpt}</blockquote>
            ) : (
              <p>No matching excerpt found. Verify this in the interview.</p>
            )}
          </div>
          <div className="hi-cv-question">
            <small>Interview question</small>
            {question}
          </div>
          <Field className="em-field">
            <TextArea
              aria-label={'Reviewer note for ' + requirement}
              value={reviewer.note}
              placeholder="Add a note for the interview…"
              rows={2}
              maxLength={1000}
              onChange={(e) => update({ reviewer: { ...reviewer, note: e.target.value } })}
            />
          </Field>
        </div>
      </Collapse>
    </li>
  )
}

export function CvFindings({
  report,
  actions,
  job,
  again,
  remove,
  change,
}: {
  actions?: ScreeningActions
  report: Screening
  job: Position
  again: () => void
  remove: () => void
  change: (r: Screening) => void
}) {
  const outdated = stale(report, job)
  const { rules } = rulesFor(job)
  const { findings } = report
  return (
    <>
      {outdated && (
        <Notice role="alert">The position has changed. Review this CV against the latest rules.</Notice>
      )}
      <ScreeningSummary {...{ report, again, remove }} />
      <div className="hi-evidence-stack">
        <div className="line hi-finding-labels">
          <small>Screening rules</small>
          <small>Confirmed by CV?</small>
        </div>
        <ol aria-label="CV evidence">
          {findings.map((finding, index) => (
            <FindingRow
              key={index}
              finding={finding}
              rule={outdated ? undefined : rules.find((r) => r.label === finding.requirement)}
              update={(patch) =>
                change({
                  ...report,
                  findings: findings.map((f, i) => (i === index ? { ...f, ...patch } : f)),
                })
              }
            />
          ))}
        </ol>
      </div>
      {actions && !outdated && <ScreeningDecision actions={actions} />}
    </>
  )
}
