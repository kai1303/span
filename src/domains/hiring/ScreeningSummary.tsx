import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { ArrowRight, Ellipsis, Trash2 } from 'lucide-react'
import { Button, Dropdown, Field, Panel, TextArea } from '../../design-system/primitives'
import { agentNames } from '../workspace/agents'
import { screeningHighlights, type Screening } from './screening'
import type { RoundSettings } from './model'
import { shortDate } from './Tables'

export type ScreeningActions = {
  round: RoundSettings['round']
  advance: (form: HTMLFormElement) => void
  reject: (form: HTMLFormElement, reason: string) => void
}

type Props = {
  report: Screening
  again: () => void
  remove: () => void
}

export function ScreeningSummary({ report, again, remove }: Props) {
  const local = report.method === 'local'
  return (
    <Panel className="hi-summary" aria-label="Screening summary">
      <div className="line hi-tools">
        <h3>
          {!local && <TwoToneIcon {...workspaceGlyphs.briefing} size="auto" />}
          {local ? 'CV summary' : 'AI summary'}
        </h3>
        <small>
          {report.method === 'local' ? 'Local check' : agentNames[report.method]} · {shortDate(report.day)}
        </small>
        <Button variant="quiet" className="end" onClick={again}>
          Review again
        </Button>
        <Dropdown
          className="quiet hi-review-more"
          align="end"
          label="More screening actions"
          trigger={<Ellipsis aria-hidden />}
          options={[{ value: 'remove', label: 'Remove review', icon: <Trash2 aria-hidden /> }]}
          onSelect={remove}
        />
      </div>
      <dl aria-live="polite">
        {screeningHighlights(report).map(({ label, items }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {items.slice(0, 4).join(', ')}
              {items.length > 4 && ' +' + (items.length - 4)}
            </dd>
          </div>
        ))}
      </dl>
    </Panel>
  )
}

export function ScreeningDecision({ actions }: { actions: ScreeningActions }) {
  const [reason, write] = useState<string>()
  if (reason !== undefined)
    return (
      <Panel className="hi-summary-actions hi-steps" aria-label="Reject candidate">
        <Field className="em-field">
          Decision reason
          <TextArea
            autoFocus
            rows={2}
            maxLength={4096}
            value={reason}
            onChange={(e) => write(e.target.value)}
            placeholder="Explain the job-related reason for this decision"
          />
        </Field>
        <small>Confirming saves the review and closes this application. This decision is final.</small>
        <div className="line hi-tools">
          <Button variant="quiet" onClick={() => write(undefined)}>
            Cancel
          </Button>
          <Button
            variant="pill"
            className="end hi-reject"
            disabled={!reason.trim()}
            onClick={(e) => actions.reject(e.currentTarget.form!, reason.trim())}
          >
            Confirm rejection
          </Button>
        </div>
      </Panel>
    )
  return (
    <div className="hi-summary-actions hi-screen-actions line hi-tools">
      <Button variant="pill" className="hi-reject" onClick={() => write('')}>
        Reject
      </Button>
      <small>First round · {actions.round}</small>
      <Button variant="primary" onClick={(e) => actions.advance(e.currentTarget.form!)}>
        Advance to interview <ArrowRight />
      </Button>
    </div>
  )
}
