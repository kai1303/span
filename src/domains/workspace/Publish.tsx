import { LoadingIndicator } from '../../design-system/primitives'
import { useState } from 'react'
import { motion } from 'motion/react'
import { ArrowUpRight, Send, Copy } from 'lucide-react'
import {
  Anchor,
  Button,
  Checkbox,
  Field,
  Input,
  Modal,
  MotionButton,
  Pill,
  Select,
  Switcher,
  useControlMotion,
} from '../../design-system'
import { names, type RecordItem } from '../../workspace'
import { example } from './repository'
import { publish, useOutbound } from './useOutbound'
import {
  active,
  destinations,
  guidance,
  notionPage,
  setupHint,
  limitWarning,
  phases,
  providers,
  publishable,
  requestFor,
  type Job,
  type Provider,
  type Review,
} from './publishing'
import { mailTarget, mailbox } from './gmail'
import { IntegrationLogo } from './IntegrationLogo'
import './publish.css'

export function PublishButton({
  item,
  commit,
  disabled,
}: {
  item: RecordItem
  commit?: () => Promise<boolean>
  disabled?: boolean
}) {
  const [open, show] = useState(false)
  if (example || !publishable(item)) return null
  return (
    <>
      <Button
        variant="action"
        disabled={disabled}
        onClick={async () => {
          if (!commit || (await commit())) show(true)
        }}
      >
        <Send />
        Publish
      </Button>
      {open && <PublishDialog key={item.id} id={item.id} close={() => show(false)} />}
    </>
  )
}
export function Status({ job }: { job: Job }) {
  return (
    <Pill
      tone={
        job.phase === 'sent'
          ? 'positive'
          : active(job)
            ? 'accent'
            : job.phase === 'failed'
              ? 'negative'
              : 'warning'
      }
    >
      {job.provider === 'gmail' && job.phase === 'sent'
        ? job.target.startsWith('draft:')
          ? 'Draft saved'
          : 'Sent'
        : phases[job.phase]}
    </Pill>
  )
}
export function PublishDialog({ id, initial, close }: { id: string; initial?: Job; close: () => void }) {
  const { data, tag, error, refresh } = useOutbound<Review>(id)
  const [provider, choose] = useState<Provider | undefined>(initial?.provider)
  const [repo, select] = useState(initial?.provider === 'github' ? initial.target : '')
  const [team, edit] = useState(initial?.provider === 'linear' ? initial.target : '')
  const [channel, setChannel] = useState(initial?.provider === 'slack' ? initial.target : '')
  const [parent, setParent] = useState(initial?.provider === 'notion' ? initial.target : '')
  const [dashboard, setDashboard] = useState(
    initial?.provider === 'grafana' ? (initial.target.split('/d/').at(-1) ?? '') : '',
  )
  const [incident, setIncident] = useState(initial?.provider === 'pagerduty' ? initial.target : '')
  const originalMail = initial?.provider === 'gmail' ? mailTarget(initial.target) : undefined
  const [recipient, setRecipient] = useState(originalMail?.to ?? '')
  const [direct, setDirect] = useState(originalMail?.mode === 'send')
  const [confirmation, confirm] = useState('')
  const [copied, mark] = useState('')
  const [body, include] = useState(!!originalMail && !!initial?.description)
  const [overwrite, allow] = useState(false)
  const [pending, wait] = useState(false)
  const [sent, track] = useState<{ id: string; url: string }>()
  const [problem, fail] = useState('')
  const { reveal, interactive, update } = useControlMotion()
  const options = data ? destinations(data.choices) : []
  const app = provider ?? options[0]
  const available = options.includes(app)
  const target =
    {
      gmail: (direct ? 'send' : 'draft') + ':' + (data?.choices.gmail ?? '') + ':' + recipient,
      github: repo,
      linear: team,
      slack: channel,
      jira: data?.choices.jira,
      googlecalendar: data?.choices.calendar,
      googlemeet: 'Google Meet',
      googledrive: 'My Drive',
      notion: notionPage(parent),
      grafana: data?.choices.grafana && dashboard ? data.choices.grafana + '/d/' + dashboard : '',
      pagerduty: incident,
    }[app] ?? ''
  const changed =
    initial?.provider === app &&
    ((app === 'gmail' && originalMail?.from !== data?.choices.gmail) ||
      (['jira', 'googlecalendar'].includes(app) && initial.target !== target) ||
      (app === 'grafana' && !!data && !initial.target.startsWith(data.choices.grafana + '/d/')))
  const warning = data && app && limitWarning(data, app, body)
  const meet = app === 'googlemeet'
  const job = data?.jobs.find((j) => j.provider === app && j.target === target)
  const gmail = app === 'gmail'
  const approval =
    gmail && direct && body && data?.body && mailbox(recipient)
      ? JSON.stringify([target, tag, data.preview.title, data.body])
      : ''
  const input =
    !changed &&
    data &&
    app &&
    requestFor(data, app, target, body, overwrite, approval && approval === confirmation ? recipient : '')
  const accepted = !!sent && sent.id === job?.id
  const success = !!job?.unchanged && job.description === body
  const busy = pending || (!error && !!sent && !accepted) || !!(job && active(job))
  const preview = data?.preview
  function reset() {
    confirm('')
    setDirect(false)
    include(false)
    allow(false)
    fail('')
    mark('')
    track(undefined)
  }
  async function send() {
    if (!input || busy || !tag || error) return
    confirm('')
    choose(input.provider)
    wait(true)
    fail('')
    try {
      track(await publish(id, tag, input))
      allow(false)
    } catch (e) {
      fail((e as Error).message)
      include(false)
      allow(false)
    } finally {
      wait(false)
    }
  }
  function actionLabel() {
    if (job?.overwrite) return 'Replace selected fields'
    if (gmail) return direct ? 'Authorize & send' : 'Save Gmail draft'
    if (meet) return 'Create Meet link'
    if (app === 'slack') return job?.url ? 'Update message' : 'Post to Slack'
    if (app === 'googlecalendar') return 'Authorize & publish'
    if (app === 'googledrive') return job?.url ? 'Authorize & update' : 'Save to Drive'
    if (app === 'notion') return job?.url ? 'Update page' : 'Create page'
    if (app === 'grafana') return job?.url ? 'Update annotation' : 'Add annotation'
    if (app === 'pagerduty') return job?.url ? 'Update note' : 'Add note'
    if (job?.url) return 'Update linked item'
    return app === 'jira' ? 'Create Jira task' : 'Publish issue'
  }
  return (
    <Modal
      title={data ? 'Publish ' + names[data.kind] : 'Publish'}
      size="compact"
      busy={pending}
      onClose={close}
      footer={
        <>
          <Button variant="quiet" onClick={close} disabled={pending}>
            {sent || success ? 'Done' : 'Cancel'}
          </Button>
          {error ? (
            <Button variant="action" onClick={refresh}>
              Refresh
            </Button>
          ) : (
            available &&
            !changed &&
            !success && (
              <MotionButton
                variant="primary"
                {...interactive}
                disabled={!input || busy || !tag}
                onClick={send}
              >
                <Send />
                {busy ? 'Publishing…' : actionLabel()}
              </MotionButton>
            )
          )}
        </>
      }
    >
      <div className="pub-body">
        {(error || problem) && <div role="alert">{error || problem}</div>}
        {!data && !error && <LoadingIndicator block label="Loading saved record" />}
        {data && preview && (
          <motion.div {...reveal} className="pub-body">
            {options.length > 0 && (
              <Switcher
                fit
                label="Publish destination"
                options={options}
                optionLabel={(key) => providers[key]}
                icon={(key) => <IntegrationLogo id={key} />}
                value={app}
                disabled={busy}
                onChange={(key) => {
                  choose(key)
                  reset()
                }}
                onReselect={reset}
              />
            )}
            {!available || changed ? (
              <div className="pub-note">
                {changed
                  ? 'Destination changed. Reopen this record from Outbox or check '
                  : 'Connect or resume '}
                {provider ? providers[provider] : setupHint[data.kind]} in{' '}
                <Anchor href="#/integrations" onClick={close}>
                  Integrations
                </Anchor>{' '}
                to publish.
              </div>
            ) : (
              <>
                {gmail ? (
                  <>
                    <div className="line pub-target">
                      From <strong>{data.choices.gmail}</strong>
                    </div>
                    <Field className="line pub-target">
                      To
                      <Input
                        aria-label="Recipient email"
                        type="email"
                        placeholder="name@example.com"
                        autoComplete="off"
                        disabled={busy}
                        value={recipient}
                        maxLength={254}
                        onChange={(e) => {
                          setRecipient(e.target.value.trim().toLowerCase())
                          confirm('')
                          track(undefined)
                          fail('')
                        }}
                      />
                    </Field>
                    {recipient && !mailbox(recipient) && (
                      <small>Enter one email address without a display name.</small>
                    )}
                    <Switcher
                      fit
                      label="Gmail delivery"
                      options={['Save draft', 'Send email']}
                      value={direct ? 'Send email' : 'Save draft'}
                      disabled={busy}
                      onChange={(name) => {
                        setDirect(name === 'Send email')
                        confirm('')
                        track(undefined)
                        fail('')
                      }}
                    />
                  </>
                ) : app === 'github' ? (
                  <div className="line pub-target">
                    Repository
                    <Select<string>
                      label="Choose repository"
                      options={data.choices.repos.map((value) => ({ value, label: value }))}
                      value={repo}
                      disabled={busy}
                      onChange={(v) => {
                        select(v)
                        reset()
                      }}
                    />
                  </div>
                ) : app === 'linear' ? (
                  <Field className="line pub-target">
                    Team key{' '}
                    <Input
                      placeholder="ENG"
                      value={team}
                      maxLength={32}
                      disabled={busy}
                      onChange={(e) => {
                        edit(e.target.value.toUpperCase().trim())
                        reset()
                      }}
                    />
                  </Field>
                ) : app === 'slack' ? (
                  <Field className="line pub-target">
                    Channel ID
                    <Input
                      placeholder="C0123456789"
                      value={channel}
                      disabled={busy}
                      autoComplete="off"
                      spellCheck={false}
                      onChange={(e) => {
                        setChannel(e.target.value.toUpperCase().trim())
                        reset()
                      }}
                    />
                  </Field>
                ) : app === 'jira' ? (
                  <div className="line pub-target">
                    Jira project
                    <strong className="clip" title={target}>
                      {target.replace('https://', '')}
                    </strong>
                  </div>
                ) : app === 'notion' ? (
                  <>
                    <Field className="line pub-target">
                      Parent page
                      <Input
                        placeholder="Notion URL or page ID"
                        aria-label="Parent page"
                        value={parent}
                        disabled={busy}
                        autoComplete="off"
                        spellCheck={false}
                        onChange={(e) => {
                          setParent(e.target.value.trim())
                          reset()
                        }}
                      />
                    </Field>
                    {parent &&
                      (target ? (
                        <Anchor
                          target="_blank"
                          rel="noopener noreferrer"
                          href={'https://www.notion.so/' + target.replaceAll('-', '')}
                        >
                          Review parent page ↗
                        </Anchor>
                      ) : (
                        <small>Enter a Notion page URL or its 32-character ID.</small>
                      ))}
                  </>
                ) : app === 'googledrive' ? (
                  <div className="line pub-target">
                    My Drive<strong className="clip">{preview.title}.md</strong>
                  </div>
                ) : app === 'grafana' ? (
                  <>
                    <Field className="line pub-target">
                      Dashboard UID
                      <Input
                        placeholder="e.g. release-ops"
                        value={dashboard}
                        disabled={busy}
                        autoComplete="off"
                        spellCheck={false}
                        onChange={(e) => {
                          setDashboard(e.target.value.trim())
                          reset()
                        }}
                      />
                    </Field>
                    <small>{data.choices.grafana} · Use the ID after /d/ in the dashboard URL.</small>
                  </>
                ) : app === 'pagerduty' ? (
                  <Field className="line pub-target">
                    Incident ID
                    <Input
                      placeholder="e.g. Q123ABC"
                      value={incident}
                      disabled={busy}
                      autoComplete="off"
                      spellCheck={false}
                      onChange={(e) => {
                        setIncident(e.target.value.trim().toUpperCase())
                        reset()
                      }}
                    />
                  </Field>
                ) : meet ? null : (
                  <div className="line pub-target">
                    Primary calendar <strong className="clip">{target}</strong>
                  </div>
                )}
                {data.tooLong && <small>Text over 16 KB is excluded. You can still publish the title.</small>}
                {data.body && (
                  <Field className="line">
                    <Checkbox
                      checked={body}
                      disabled={busy}
                      onChange={(e) => {
                        confirm('')
                        include(e.target.checked)
                        allow(false)
                        track(undefined)
                      }}
                    />
                    {data.kind === 'document'
                      ? 'Include document text'
                      : data.kind === 'issue'
                        ? 'Include task description'
                        : 'Include event details'}
                  </Field>
                )}
              </>
            )}
            <div className="pub-preview">
              <small>
                {gmail ? 'Subject' : meet ? 'Local meeting' : success ? 'Published fields' : 'Preview'}
              </small>
              <strong>{preview.title}</strong>
              {preview.start && !preview.end && (
                <span>{app === 'pagerduty' ? preview.start : new Date(preview.start).toLocaleString()}</span>
              )}
              {preview.start && preview.end && (
                <span>
                  {new Date(preview.start).toLocaleString()} – {new Date(preview.end).toLocaleString()} ·
                  Local time
                </span>
              )}
              {body && data.body && (
                <motion.div {...reveal} className="pub-description">
                  {data.body}
                </motion.div>
              )}
            </div>
            {available && gmail && !changed ? (
              <div className="pub-body">
                <div className="pub-note">
                  {success
                    ? direct
                      ? 'Sent to ' + recipient + '.'
                      : 'Saved in Gmail Drafts. No email was sent.'
                    : direct
                      ? 'Sends a new email after Google approval. Existing Gmail drafts stay unchanged.'
                      : 'Creates a new draft in Gmail for you to review. Nothing is sent.'}
                  {!body &&
                    !success &&
                    (direct
                      ? ' Include the saved text to send.'
                      : ' This draft will contain only the subject.')}
                </div>
                {direct && approval && !busy && !success && (
                  <Field className="line">
                    <Checkbox
                      checked={confirmation === approval}
                      onChange={(e) => confirm(e.target.checked ? approval : '')}
                    />
                    Send this message to {recipient}
                  </Field>
                )}
              </div>
            ) : (
              available &&
              !gmail && (
                <div className="pub-note">
                  {meet && success
                    ? 'This link belongs to the saved meeting. Use it again after rescheduling.'
                    : app === 'jira' && job?.url
                      ? 'Updates the linked Jira task in this project.'
                      : guidance[app]}{' '}
                  {data.kind === 'document' && !body && !job?.url
                    ? 'Only the title will be saved. The new ' +
                      (app === 'googledrive' ? 'file' : 'page') +
                      ' will be empty.'
                    : ''}
                  {job?.url && !body && ['pagerduty', 'grafana'].includes(app) && !success
                    ? 'This update removes any previous details.'
                    : ''}
                  {job?.url && !body && data.kind === 'document'
                    ? 'Existing document text stays unchanged.'
                    : ''}
                  {job?.url && !body && data.kind === 'issue'
                    ? app === 'slack'
                      ? 'Updating with just the title replaces the entire previous post.'
                      : 'Existing issue descriptions stay unchanged.'
                    : ''}
                </div>
              )
            )}
            {warning && <div role="alert">{warning}</div>}
            {changed && initial?.url && (
              <Anchor href={initial.url} target="_blank" rel="noopener noreferrer">
                Open original item
              </Anchor>
            )}
            {job && (
              <motion.div className="pub-body" key={job.id + job.phase} {...update} role="status">
                <div className="line">
                  <Status job={job} />
                  {job.url && (
                    <Anchor className="line" href={job.url} target="_blank" rel="noopener noreferrer">
                      Open in {providers[job.provider]} <ArrowUpRight size={14} />
                    </Anchor>
                  )}
                  {job.phase === 'authorizing' && accepted && sent.url && (
                    <Anchor href={sent.url} target="_blank" rel="noopener noreferrer">
                      Continue with Google
                    </Anchor>
                  )}
                </div>
                {meet && job.url && (
                  <div className="line">
                    <span className="clip">{job.url}</span>
                    <Button
                      className="end"
                      variant="action"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(job.url!)
                          mark('Copied')
                        } catch {
                          mark('Select the link to copy')
                        }
                      }}
                    >
                      <Copy />
                      {copied || 'Copy link'}
                    </Button>
                  </div>
                )}
                {job.message && <span>{job.message}</span>}
                {job.overwrite && !busy && (
                  <Field className="line">
                    <Checkbox checked={overwrite} onChange={(e) => allow(e.target.checked)} />I reviewed the
                    external changes and want to replace these fields.
                  </Field>
                )}
              </motion.div>
            )}
          </motion.div>
        )}
      </div>
    </Modal>
  )
}
