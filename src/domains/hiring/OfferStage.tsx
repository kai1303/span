import { Button, DatePicker, Field, Input, TextArea } from '../../design-system/primitives'
import { parseDay } from '../../design-system/dates'
import { current, type Candidate, type CandidateData, type Position } from './model'
import { editError, offerSummary, type OfferEdit } from './offers'
import './offer.css'

export type OfferActions = {
  edit?: OfferEdit
  setEdit: (value?: OfferEdit) => void
  decide: (form: HTMLFormElement, outcome: 'Hired' | 'Offer declined') => void
}
type Props = {
  row: Candidate
  position?: Position
  today: string
  change: (patch: Partial<CandidateData>) => void
  offer: OfferActions
}

const format = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const date = (value?: string) =>
  value ? <time dateTime={value}>{format.format(parseDay(value))}</time> : 'Not set'

export function OfferStage({ row, position, today, change, offer }: Props) {
  const { edit, setEdit, decide } = offer
  const { visit, terms, status, exit, canDecide } = offerSummary(row.candidate)
  const entries = row.candidate.offers ?? []
  const active = current(row).stage === 'Offer'
  const error = edit && editError(edit)
  if (visit < 0)
    return (
      <small>
        Review the interview feedback before making an offer{position ? ' for ' + position.title : ''}.
      </small>
    )
  const overdue = active && status === 'Sent' && terms?.deadline && terms.deadline < today
  const outcome = status === 'Accepted' || status === 'Declined'
  return (
    <div className="hi-steps hi-offer">
      <div className="line hi-offer-title">
        <strong>{position?.title || 'No position selected'}</strong>
        {active && !edit && (
          <Button
            variant="quiet"
            onClick={() =>
              setEdit({
                kind: 'Draft',
                visit,
                day: today,
                compensation: terms?.compensation ?? '',
                start: terms?.start ?? '',
                deadline: terms?.deadline ?? '',
              })
            }
          >
            {terms ? 'Edit offer' : 'Add offer details'}
          </Button>
        )}
      </div>
      {edit?.kind === 'Draft' ? (
        <>
          <Field className="em-field">
            Compensation
            <Input
              autoFocus
              maxLength={4096}
              value={edit.compensation}
              placeholder="USD 135,000 / year + equity"
              onChange={(e) => setEdit({ ...edit, compensation: e.target.value })}
            />
          </Field>
          <div className="hi-offer-dates">
            <div className="em-field">
              Proposed start date
              <DatePicker
                label="Proposed start date"
                value={edit.start}
                onChange={(start) => setEdit({ ...edit, start })}
              />
            </div>
            <div className="em-field">
              Response deadline
              <DatePicker
                label="Response deadline"
                value={edit.deadline}
                onChange={(deadline) => setEdit({ ...edit, deadline })}
              />
            </div>
          </div>
        </>
      ) : terms ? (
        <dl className="hi-offer-terms">
          <div>
            <dt>Compensation</dt>
            <dd>{terms.compensation}</dd>
          </div>
          <div>
            <dt>Proposed start date</dt>
            <dd>{date(terms.start)}</dd>
          </div>
          <div>
            <dt>Response deadline</dt>
            <dd data-late={!!overdue}>
              {date(terms.deadline)}
              {overdue && ' · Overdue'}
            </dd>
          </div>
        </dl>
      ) : (
        <small>
          {active && !canDecide
            ? 'Add the terms before marking the offer as sent.'
            : 'Offer terms were not recorded.'}
        </small>
      )}
      {edit?.kind === 'Response' && (
        <Field className="em-field">
          Candidate response
          <TextArea
            autoFocus
            rows={3}
            maxLength={4096}
            placeholder="What did the candidate say?"
            value={edit.note}
            onChange={(e) => setEdit({ ...edit, note: e.target.value })}
          />
        </Field>
      )}
      {edit ? (
        <>
          {error && <small>{error}</small>}
          <div className="line hi-tools">
            <Button
              variant="pill"
              disabled={!!error}
              onClick={() => {
                change({ offers: [...entries, edit] })
                setEdit()
              }}
            >
              Done
            </Button>
            <Button variant="quiet" onClick={() => setEdit()}>
              Discard edit
            </Button>
          </div>
        </>
      ) : (
        active &&
        (canDecide ? (
          <div className="line hi-tools hi-summary-actions hi-offer-actions">
            {terms && (
              <Button
                variant="quiet"
                onClick={() => setEdit({ kind: 'Response', visit, day: today, note: '' })}
              >
                Add response
              </Button>
            )}
            <Button variant="pill" onClick={(e) => decide(e.currentTarget.form!, 'Offer declined')}>
              Offer declined
            </Button>
            <Button
              variant="primary"
              disabled={!position}
              onClick={(e) => decide(e.currentTarget.form!, 'Hired')}
            >
              Offer accepted
            </Button>
          </div>
        ) : (
          terms && (
            <div className="line hi-tools hi-summary-actions">
              <small>Record an offer you shared separately.</small>
              <Button
                variant="pill"
                onClick={() => change({ offers: [...entries, { kind: 'Sent', visit, day: today }] })}
              >
                Mark as sent
              </Button>
            </div>
          )
        ))
      )}
      {(entries.length > 0 || outcome) && (
        <div role="region" className="hi-negotiation" aria-label="Negotiation history">
          <h4>Negotiation history</h4>
          <ol>
            {entries.map((entry, i) => (
              <li key={i}>
                <span>
                  {entry.kind === 'Draft'
                    ? entries[i - 1]?.visit === entry.visit
                      ? 'Revised offer'
                      : 'Draft created'
                    : entry.kind === 'Sent'
                      ? 'Marked as sent'
                      : 'Candidate response'}
                </span>
                {date(entry.day)}
                {entry.kind === 'Draft' && (
                  <p>
                    {entry.compensation}
                    {entry.start && <> · Start {date(entry.start)}</>}
                    {entry.deadline && <> · Reply by {date(entry.deadline)}</>}
                  </p>
                )}
                {entry.kind === 'Response' && <p>{entry.note}</p>}
              </li>
            ))}
            {outcome && (
              <li>
                <span>Offer {status.toLowerCase()}</span>
                {date(exit?.day)}
                {status === 'Declined' && <p>{row.candidate.reason}</p>}
              </li>
            )}
          </ol>
        </div>
      )}
    </div>
  )
}
