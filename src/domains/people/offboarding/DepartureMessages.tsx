import { useState } from 'react'
import { ChevronRight, Mail } from 'lucide-react'
import { LoadingIndicator, Anchor, Button, Field, Input, Modal } from '../../../design-system/primitives'
import { mailbox } from '../../workspace/gmail'
import { active, phases, type Job } from '../../workspace/publishing'
import { publish, useOutbound } from '../../workspace/useOutbound'

type Message = {
  departure: 'letter'
  label: string
  preview: { title: string; description: string; start: null; end: null }
}
type Delivery = Job & { departure?: 'letter' }
type Outbox = { version: number; gmail: string | null; jobs: Delivery[]; departures: Message[] }
function status(job: Delivery) {
  return (job.phase === 'sent' ? 'Sent' : phases[job.phase]) + ' · ' + job.target.split(':').at(-1)
}

export function DepartureMessages({
  person,
  disabled,
  closed,
}: {
  person: string
  disabled: boolean
  closed: boolean
}) {
  const { data, tag, error, refresh } = useOutbound<Outbox>(person)
  const [review, open] = useState(false)
  const jobs = data?.jobs.filter((j) => j.departure === 'letter') ?? []
  const message = data?.departures?.find((m) => m.departure === 'letter')
  if (closed && !jobs.length) return null
  return (
    <div className="departure-group">
      {error ? (
        <div role="alert">
          {error} <Button onClick={refresh}>Retry</Button>
        </div>
      ) : !data ? (
        <LoadingIndicator block label="Loading offboarding letter" />
      ) : closed ? (
        <>
          <h3>Offboarding letter</h3>
          {jobs.map((job) => (
            <small key={job.id}>{status(job)}</small>
          ))}
        </>
      ) : !message ? (
        <small>Offboarding letter unavailable. Check the saved plan and Span API.</small>
      ) : (
        <Button
          className="line departure-email"
          aria-label="Offboarding letter"
          disabled={disabled}
          onClick={() => open(true)}
        >
          <Mail />
          <span>
            Offboarding letter
            <small>
              {disabled ? 'Save changes before reviewing' : jobs[0] ? status(jobs[0]) : 'Employee'}
            </small>
          </span>
          <ChevronRight className="end" />
        </Button>
      )}
      {review && data && (
        <ReviewEmail {...{ person, data, tag, error, jobs, message }} close={() => open(false)} />
      )}
    </div>
  )
}

function ReviewEmail({
  person,
  data,
  tag,
  error,
  jobs,
  message,
  close,
}: {
  person: string
  data: Outbox
  tag?: string
  error: string
  jobs: Delivery[]
  message?: Message
  close: () => void
}) {
  const [address, edit] = useState('')
  const [busy, lock] = useState(false)
  const [issue, report] = useState('')
  const [auth, track] = useState<{ id: string; url: string }>()
  const to = address.trim().toLowerCase()
  const valid = mailbox(to)
  const job = jobs.find((j) => j.id === auth?.id)
  const pending = !!auth && (!job || active(job))
  const blocked = jobs.some((j) => active(j) || j.phase === 'uncertain')
  const sent = job?.phase === 'sent'
  const ready = valid && !error && !blocked && !pending && !busy && !sent && !!message
  const { gmail, version } = data
  async function send() {
    if (!ready || !gmail || !tag || !message) return
    report('')
    lock(true)
    try {
      const request = {
        provider: 'gmail' as const,
        target: 'send:' + gmail + ':' + to,
        version,
        confirmSend: to,
        overwrite: false,
        preview: message.preview,
        departure: message.departure,
      }
      track(await publish(person, tag, request))
    } catch (e) {
      report((e as Error).message)
    } finally {
      lock(false)
    }
  }
  const href =
    message && ready
      ? 'mailto:' +
        to +
        '?subject=' +
        encodeURIComponent(message.preview.title) +
        '&body=' +
        encodeURIComponent(message.preview.description.replaceAll('\n', '\r\n'))
      : undefined
  return (
    <Modal
      size="drawer"
      title="Offboarding letter"
      busy={busy}
      onClose={close}
      footer={
        <>
          <Button variant="pill" disabled={busy} onClick={close}>
            Back to plan
          </Button>
          {gmail && !pending && !sent && (
            <Button variant="primary" disabled={!ready || !tag} onClick={send}>
              Authorize &amp; send
            </Button>
          )}
          {!gmail && href && (
            <Anchor className="pill" href={href}>
              Open mail app
            </Anchor>
          )}
        </>
      }
    >
      <div className="ob-drawer">
        <Field className="em-field">
          Employee email
          <Input
            type="email"
            autoComplete="off"
            maxLength={254}
            placeholder="employee@example.com"
            value={address}
            disabled={busy || pending || sent || blocked}
            onChange={(e) => {
              edit(e.target.value)
              report('')
            }}
          />
        </Field>
        {address && !valid && <small>Enter one valid email address.</small>}
        <small>
          {gmail ? 'From ' + gmail : 'Review and send in your mail app. Span cannot track delivery there.'}
        </small>
        {(error || issue) && <div role="alert">{error || issue}</div>}
        {pending && !job && <small role="status">Checking delivery…</small>}
        {auth?.url && (!job || job.phase === 'authorizing') && (
          <Anchor href={auth.url} target="_blank" rel="noreferrer">
            Open Google authorization
          </Anchor>
        )}
        {jobs.map((j) => (
          <small key={j.id} role="status">
            {status(j)} {j.message}
          </small>
        ))}
        {message ? (
          <div className="departure-group">
            <h3>{message.preview.title}</h3>
            <div className="departure-copy">{message.preview.description}</div>
          </div>
        ) : (
          <small>This preview is no longer available. Reopen the saved plan.</small>
        )}
      </div>
    </Modal>
  )
}
