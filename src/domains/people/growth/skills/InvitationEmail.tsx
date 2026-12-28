import { useState } from 'react'
import { Mail } from 'lucide-react'
import { Anchor, Button } from '../../../../design-system/primitives'
import { publish, useOutbound } from '../../../workspace/useOutbound'
import { phases, type Queue } from '../../../workspace/publishing'
import { invitationEmail, type Link } from './invitations'

type Delivery = Pick<Queue, 'jobs' | 'version'> & { gmail: string | null }
export function InvitationEmail({ person, invite, to }: { person: string; invite: Link; to: string }) {
  const { data, tag, error } = useOutbound<Delivery>(person)
  const [auth, track] = useState<{ id: string; url: string }>()
  const [sending, wait] = useState(false)
  const [message, report] = useState('')
  const mail = invitationEmail(to, invite)
  const job = data?.jobs.find((j) => j.id === auth?.id)
  async function send() {
    if (!mail || !data?.gmail || !tag || sending) return
    wait(true)
    report('')
    try {
      track(
        await publish(person, tag, {
          provider: 'gmail',
          target: 'send:' + data.gmail + ':' + to,
          version: data.version,
          confirmSend: to,
          overwrite: false,
          preview: mail.preview,
        }),
      )
    } catch (e) {
      report((e as Error).message)
    } finally {
      wait(false)
    }
  }
  if (auth && job?.phase !== 'failed')
    return (
      <div role="status">
        {job?.phase === 'sent'
          ? 'Invitation sent to ' + job.target.split(':').at(-1)
          : job?.message || (job ? phases[job.phase] : 'Checking delivery…')}
        {auth.url && (!job || job.phase === 'authorizing') && (
          <Anchor className="quiet" target="_blank" rel="noreferrer" href={auth.url}>
            Open Google authorization
          </Anchor>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    )
  return (
    <>
      {data?.gmail && (
        <small>
          Send the private link from {data.gmail} to {to || 'the engineer'}.
        </small>
      )}
      {to && !mail && <small>Enter one valid email address.</small>}
      <div className="line">
        {mail && (
          <Anchor className="pill" href={mail.href}>
            <Mail /> Compose email
          </Anchor>
        )}
        {data?.gmail && (
          <Button className="end" variant="primary" disabled={!mail || sending} onClick={send}>
            Authorize &amp; send
          </Button>
        )}
      </div>
      {(message || job?.message) && <p role="alert">{message || job?.message}</p>}
    </>
  )
}
