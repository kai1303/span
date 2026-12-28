import { DatePicker, Select, TimePicker } from '../../design-system/primitives'
import type { RecordItem } from '../../workspace'
import { claimRelation } from './knowledge'
import { eligibleOwner, type Plan } from './recommendations'
import type { Choice } from './recommendationActions'

type Props = {
  plan: Plan
  items: RecordItem[]
  today: string
  choice: Choice
  change: (value: Choice) => void
  disabled: boolean
}
export function ActionFields({ plan, items, today, choice, change, disabled }: Props) {
  const select = (selected: string) => change({ ...choice, selected })
  const date = (label: string, min = today) => (
    <div className="em-field">
      {label}
      <DatePicker
        label={label}
        required
        min={min}
        max={plan.kind === 'calendar' ? plan.deadline : undefined}
        value={choice.day}
        disabled={disabled}
        onChange={(day) => change({ ...choice, day })}
      />
    </div>
  )
  switch (plan.kind) {
    case 'date': {
      const label = plan.row.kind === 'risk' ? 'Review date' : 'Delivery date'
      return (
        <div className="em-fields">
          <div className="em-field">
            Current date<strong>{plan.row.target || 'Not set'}</strong>
          </div>
          {date(label, [plan.row.start, plan.minimum ?? today, today].sort().at(-1))}
          <small className="em-wide">
            Only the {label.toLowerCase()} changes. The status stays {plan.row.status}.
          </small>
        </div>
      )
    }
    case 'assign':
      return (
        <div className="em-field">
          New owner
          <Select
            label="New owner"
            value={choice.selected}
            disabled={disabled}
            options={[
              { value: '', label: 'Choose an owner' },
              ...items.filter(eligibleOwner).map((r) => ({
                value: r.id,
                label: r.title + ' · ' + (r.role || r.kind) + ' · ' + r.id.slice(0, 8),
              })),
            ]}
            onChange={select}
          />
          <small>Replaces Unassigned on this record only.</small>
        </div>
      )
    case 'retire': {
      const selected = plan.decisions.find((r) => r.id === choice.selected)
      const other = plan.decisions.find((r) => r.id !== choice.selected)
      return (
        <>
          <div className="em-field">
            Decision to cancel
            <Select
              label="Decision to cancel"
              disabled={disabled}
              value={choice.selected}
              options={[
                { value: '', label: 'Choose a decision' },
                ...plan.decisions.map((r) => ({ value: r.id, label: r.title + ' · ' + r.id.slice(0, 8) })),
              ]}
              onChange={select}
            />
          </div>
          {plan.decisions.map((r) => (
            <div key={r.id}>
              <strong>
                {r.title} · {r.id.slice(0, 8)}
              </strong>
              <div>{r.rationale || r.body}</div>
              <small>
                {r.id === selected?.id
                  ? r.status + ' → Canceled'
                  : selected && other?.id === r.id
                    ? 'Keep · ' + r.status
                    : r.status}
              </small>
            </div>
          ))}
          <small>Canceling a completed decision clears its completion date. Both records stay in Span.</small>
        </>
      )
    }
    case 'dismiss': {
      const claim = plan.claims.find((c) => c.id === choice.selected)
      return (
        <>
          <div className="em-field">
            Claim to dismiss
            <Select
              label="Claim to dismiss"
              disabled={disabled}
              value={choice.selected}
              options={[
                { value: '', label: 'Choose a claim' },
                ...plan.claims.map((c, index) => ({
                  value: c.id,
                  label: index + 1 + '. ' + c.subject + ' ' + claimRelation(c) + ' ' + c.object,
                })),
              ]}
              onChange={select}
            />
          </div>
          {claim && (
            <div>
              <strong>
                {claim.subject} {claimRelation(claim)} {claim.object}
              </strong>
              <div>“{claim.quote}”</div>
              <small>
                {claim.title} · {claim.approved ? 'Approved' : 'Pending'} → Dismissed
              </small>
            </div>
          )}
          <small>
            This removes the selected evidence from Span’s graph and review queue. The source stays intact.
            Other evidence may still support the link.
          </small>
        </>
      )
    }
    case 'calendar':
      return (
        <div className="em-fields">
          <strong className="em-wide">{plan.title}</strong>
          {date('Date')}
          <div className="em-field">
            Start time
            <TimePicker
              label="Start time"
              value={choice.time}
              required
              disabled={disabled}
              onChange={(time) => change({ ...choice, time })}
            />
          </div>
          <small className="em-wide">
            15 minutes · Local time · Span Calendar{plan.source && ' · Linked to ' + plan.source.title}
          </small>
          <small className="em-wide">
            Only your Span calendar changes. No invitations or messages will be sent.
          </small>
        </div>
      )
    case 'register': {
      const projectId = plan.subject?.kind === 'project' ? plan.subject.id : plan.subject?.projectId
      return (
        <>
          <strong>{plan.title}</strong>
          <div>{plan.upstream ? 'Dependency on ' + plan.upstream.title : 'Risk'} · Medium · In Progress</div>
          <small>{items.find((r) => r.id === projectId)?.title || 'No project'} · Unassigned</small>
          {date('Review date')}
        </>
      )
    }
    case 'compare':
      return (
        <small>
          Read-only comparison of {plan.finding.entries.length} entries. This won’t merge or edit records.
        </small>
      )
  }
}
