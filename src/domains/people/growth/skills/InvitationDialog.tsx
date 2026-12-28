import { useState } from 'react'
import { Copy } from 'lucide-react'
import { Button, Field, Input, Modal, Select } from '../../../../design-system/primitives'
import { period } from './assessment'
import { InvitationEmail } from './InvitationEmail'
import { type Link } from './invitations'

type Props = {
  person: string
  name: string
  quarters: string[]
  local: boolean
  create: (quarter: string) => Promise<Link>
  close: () => void
}
export function InvitationDialog({ person, name, quarters, local, create, close }: Props) {
  const [quarter, pick] = useState(quarters[0])
  const [email, setEmail] = useState('')
  const [invite, show] = useState<Link>()
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const [copied, mark] = useState(false)

  async function generate() {
    wait(true)
    report('')
    try {
      show(await create(quarter))
    } catch (e) {
      report((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title="Request self-assessment"
      size="compact"
      busy={busy}
      onClose={close}
      footer={
        <>
          <Button variant="quiet" disabled={busy} onClick={close}>
            {invite ? 'Done' : 'Cancel'}
          </Button>
          {!invite && (
            <Button variant="primary" onClick={generate} disabled={busy || !quarter}>
              {busy ? 'Creating…' : 'Create link'}
            </Button>
          )}
        </>
      }
    >
      <div className="skill-editor request-dialog">
        <strong>
          {name}
          {invite && ' · ' + period(invite.quarter)}
        </strong>
        {local && (
          <p className="request-local">
            Local preview only. This link opens on this computer. Connect a hosted assessment relay to invite
            by email.
          </p>
        )}
        {!invite ? (
          <>
            <div className="em-field">
              Quarter
              <Select
                label="Request quarter"
                value={quarter}
                options={quarters.map((value) => ({ value, label: period(value) }))}
                onChange={pick}
              />
            </div>
            <p>
              Anyone with this link can submit once within 14 days. Your ratings and private notes stay
              hidden.
            </p>
          </>
        ) : (
          <>
            <Field className="em-field">
              Private link
              <div className="line">
                <Input type="url" value={invite.link} readOnly onFocus={(e) => e.target.select()} />
                <Button
                  variant="pill"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(invite.link)
                      mark(true)
                    } catch {
                      report('Select and copy the link manually.')
                    }
                  }}
                >
                  <Copy />
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>
            </Field>
            <small>Copy or email this link before closing. It won’t be shown again.</small>
          </>
        )}
        {!local && (
          <Field className="em-field">
            Engineer’s email
            <Input
              type="email"
              autoComplete="off"
              placeholder="engineer@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
        )}
        {invite && !local && (
          <InvitationEmail person={person} to={email.trim().toLowerCase()} invite={invite} />
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
