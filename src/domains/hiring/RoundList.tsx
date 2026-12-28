import { useId, useState } from 'react'
import { ArrowUp, ArrowDown, ChevronDown, ChevronRight, RotateCcw } from 'lucide-react'
import { Button, Field, Input, Panel, TextArea } from '../../design-system/primitives'
import { interviewPlan, type Position, type RoundSettings } from './model'
import './screening.css'

type Props = {
  job: Position
  initial?: RoundSettings['round']
  change: (plan: RoundSettings[]) => void
}
export function RoundList({ job, initial, change }: Props) {
  const prefix = useId()
  const [selected, select] = useState(initial)
  const plan = interviewPlan(job)
  const enabled = plan.filter((r) => !r.disabled)
  const skipped = plan.filter((r) => r.disabled)
  function patch(row: RoundSettings, diff: Partial<RoundSettings>) {
    change(plan.map((r) => (r === row ? { ...row, ...diff } : r)))
  }
  function swap(a: RoundSettings, b: RoundSettings) {
    change(plan.map((r) => (r === a ? b : r === b ? a : r)))
  }
  return (
    <>
      <ol className="hi-rule-list hi-round-list" aria-label="Interview rounds">
        {enabled.map((row, i) => {
          const { round, interviewer, minutes, focus } = row
          const expanded = selected === round
          const Chevron = expanded ? ChevronDown : ChevronRight
          const id = prefix + '-' + i
          return (
            <li key={round}>
              <Button
                className="hi-rule-row"
                aria-expanded={expanded}
                aria-controls={id}
                aria-label={'Round ' + (i + 1) + ' · ' + round + ' · ' + minutes + ' min'}
                onClick={() => select(expanded ? undefined : round)}
              >
                <span className="hi-rule-title">
                  {i + 1}. {round}
                </span>
                <span className="hi-rule-priority">{minutes || '—'} min</span>
                <Chevron aria-hidden />
                <small>
                  {interviewer.trim() || 'Interviewer to be assigned'}
                  {focus.trim() ? ' · ' + focus : ''}
                </small>
              </Button>
              <div id={id}>
                {expanded && (
                  <Panel className="hi-cv-finding">
                    <div className="line hi-tools">
                      <Button variant="pill" disabled={i === 0} onClick={() => swap(row, enabled[i - 1])}>
                        <ArrowUp />
                        Move earlier
                      </Button>
                      <Button
                        variant="pill"
                        disabled={i === enabled.length - 1}
                        onClick={() => swap(row, enabled[i + 1])}
                      >
                        <ArrowDown />
                        Move later
                      </Button>
                      <Button
                        variant="quiet"
                        className="end"
                        disabled={
                          enabled.length === 1 || minutes < 1 || minutes > 480 || !Number.isInteger(minutes)
                        }
                        onClick={() => {
                          patch(row, { disabled: true })
                          select(undefined)
                        }}
                      >
                        Skip round
                      </Button>
                    </div>
                    <Field className="em-field">
                      Default interviewer
                      <Input
                        maxLength={200}
                        value={interviewer}
                        onChange={(e) => patch(row, { interviewer: e.target.value })}
                        placeholder="Choose when scheduling"
                      />
                    </Field>
                    <Field className="em-field">
                      Duration (minutes)
                      <Input
                        type="number"
                        min={1}
                        max={480}
                        required
                        value={minutes || ''}
                        onChange={(e) => patch(row, { minutes: Number(e.target.value) })}
                      />
                    </Field>
                    <Field className="em-field">
                      Interview focus
                      <TextArea
                        value={focus}
                        rows={2}
                        maxLength={1000}
                        placeholder="What should the interviewer verify?"
                        onChange={(e) => patch(row, { focus: e.target.value })}
                      />
                    </Field>
                  </Panel>
                )}
              </div>
            </li>
          )
        })}
      </ol>
      {skipped.length > 0 && (
        <Panel className="hi-steps" aria-label="Skipped rounds">
          <h3>Skipped rounds</h3>
          {skipped.map((row) => (
            <div key={row.round} className="line hi-tools">
              {row.round}
              <Button
                className="end"
                variant="pill"
                aria-label={'Restore ' + row.round}
                onClick={() => {
                  patch(row, { disabled: false })
                  select(row.round)
                }}
              >
                <RotateCcw />
                Restore
              </Button>
            </div>
          ))}
        </Panel>
      )}
    </>
  )
}
