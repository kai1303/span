import { historyError, slackSelection } from './slackHistory'
import { useState } from 'react'
import { motion } from 'motion/react'
import { LockKeyhole } from 'lucide-react'
import { Button, Checkbox, Field, Input, MotionButton, useControlMotion } from '../../design-system'
import {
  optionsFor,
  setupInfo,
  setupValid,
  type Options,
  type RemoteApp,
  type Setup,
  type Status,
} from './appConnections'

type Props = {
  app: RemoteApp
  status: Status
  pending: boolean
  cancel: () => void
  save: (setup: Setup) => void
}
export function IntegrationSetup({ app, status, pending, cancel, save }: Props) {
  const [options, change] = useState<Options>(() => status.options ?? optionsFor(app))
  const [token, enter] = useState('')
  const [apiKey, enterApiKey] = useState('')
  const [applicationKey, enterApplicationKey] = useState('')
  const {
    reveal,
    interactive: { whileTap, transition },
  } = useControlMotion()
  const atlassian = app.id === 'jira' || app.id === 'confluence'
  const { label, help } = setupInfo[app.id]
  const [history, enableHistory] = useState(!!options.slackHistory)
  const [channels, setChannels] = useState(options.slackHistory?.channels.join(', ') ?? '')
  const [threads, setThreads] = useState(options.slackHistory?.threads.join(', ') ?? '')
  const slackHistory = history ? slackSelection(channels, threads) : undefined
  const historyOnly = history && !options.fields[0]
  const hasData = options.fields.some(Boolean) || options.notionPageText
  const setup = {
    token: token.trim(),
    ...(app.id === 'datadog' && { apiKey: apiKey.trim(), applicationKey: applicationKey.trim() }),
    options: { ...options, slackHistory, ...(historyOnly && { fields: [false, false, false], targets: [] }) },
  }
  const valid = setupValid(app.id, setup, status.options)
  const groups = ['fields', 'targets'] as const
  return (
    <motion.div {...reveal} className="ic-setup">
      <p>{help}</p>
      {!status.configured && (
        <p role="alert">
          Install the Google Desktop OAuth client at{' '}
          <code>~/Library/Application Support/Workspace-EM/google-calendar.json</code> and enable the{' '}
          {app.name} API.
        </p>
      )}
      <div className="ic-credentials">
        {app.id === 'gmail' && (
          <Field>
            Gmail label
            <Input
              disabled={pending}
              value={options.label ?? ''}
              placeholder="Inbox, Starred or an exact label name"
              autoComplete="off"
              onChange={(e) => change({ ...options, label: e.target.value })}
            />
          </Field>
        )}
        {(atlassian || app.id === 'grafana') && (
          <Field>
            Site URL
            <Input
              type="url"
              disabled={pending}
              value={options.site}
              placeholder={atlassian ? 'https://company.atlassian.net' : 'https://company.grafana.net'}
              onChange={(e) =>
                change({
                  ...options,
                  site: e.target.value
                    .trim()
                    .toLowerCase()
                    .replace(/([^/:])\/$/, '$1'),
                })
              }
            />
          </Field>
        )}
        {app.id === 'sentry' && (
          <Field>
            Sentry organization slug
            <Input
              disabled={pending}
              value={options.project}
              placeholder="acme"
              onChange={(e) => change({ ...options, project: e.target.value.trim().toLowerCase() })}
            />
          </Field>
        )}
        {app.id === 'datadog' && (
          <>
            <Field>
              Datadog API key
              <Input
                type="password"
                autoComplete="new-password"
                disabled={pending}
                value={apiKey}
                placeholder={status.connected ? 'Leave blank to keep the current credential' : 'API key'}
                onChange={(e) => enterApiKey(e.target.value)}
              />
            </Field>
            <Field>
              Datadog application key
              <Input
                type="password"
                autoComplete="new-password"
                disabled={pending}
                value={applicationKey}
                placeholder={
                  status.connected ? 'Leave blank to keep the current credential' : 'Application key'
                }
                onChange={(e) => enterApplicationKey(e.target.value)}
              />
            </Field>
          </>
        )}
        {atlassian && (
          <>
            <Field>
              Atlassian email
              <Input
                type="email"
                disabled={pending}
                value={options.email}
                onChange={(e) => change({ ...options, email: e.target.value.trim() })}
              />
            </Field>
            <Field>
              {app.id === 'jira' ? 'Project key' : 'Space ID'}
              <Input
                disabled={pending}
                placeholder={app.id === 'jira' ? 'ENG' : '123456'}
                inputMode={app.id === 'jira' ? 'text' : 'numeric'}
                value={options.project}
                onChange={(e) => change({ ...options, project: e.target.value.trim().toUpperCase() })}
              />
            </Field>
          </>
        )}
        {(app.id === 'gitlab' || app.id === 'asana' || app.id === 'clickup' || app.id === 'todoist') && (
          <Field>
            {app.id === 'clickup' ? 'List ID' : app.id === 'todoist' ? 'Project ID (optional)' : 'Project ID'}
            <Input
              inputMode={app.id === 'todoist' ? 'text' : 'numeric'}
              disabled={pending}
              autoComplete="off"
              placeholder={app.id === 'todoist' ? 'All projects' : '123456'}
              value={options.project}
              onChange={(e) => change({ ...options, project: e.target.value.trim() })}
            />
          </Field>
        )}
        {label && (
          <Field>
            {label}
            <Input
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              disabled={pending}
              value={token}
              placeholder={status.connected ? 'Leave blank to keep the current credential' : label}
              onChange={(e) => enter(e.target.value)}
            />
          </Field>
        )}
      </div>
      {app.id === 'gmail' && (
        <small>
          Use Inbox, Starred, Important or an exact label name. Drafts, spam and trash are excluded.
        </small>
      )}
      {app.id === 'slack' && (
        <div className="ic-setup-group">
          <Field className="line ic-setup-option">
            <Checkbox
              disabled={pending}
              checked={history}
              onChange={(e) => {
                const on = e.target.checked
                enableHistory(on)
                if (!on && !options.fields[0]) change(optionsFor(app))
                else if (on && !status.connected) change({ ...options, fields: [false, false, false] })
              }}
            />
            Sync channels and threads for Knowledge
          </Field>
          {slackHistory && (
            <>
              <p>
                Choose up to five of each, separated by commas. Channels include recent replies. A thread link
                follows only that conversation.
              </p>
              <div className="ic-credentials">
                <Field>
                  Channel IDs
                  <Input
                    value={channels}
                    disabled={pending}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="C012ABC3456, C045DEF7890"
                    onChange={(e) => setChannels(e.target.value)}
                  />
                </Field>
                <Field>
                  Thread links
                  <Input
                    value={threads}
                    disabled={pending}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="Paste Slack message links"
                    onChange={(e) => setThreads(e.target.value)}
                  />
                </Field>
              </div>
              {historyError(slackHistory) && <p role="alert">{historyError(slackHistory)}</p>}
              <p>
                Public channels need channels:read and channels:history. Private channels need groups:read and
                groups:history. Direct messages are excluded.
              </p>
              <p>
                To schedule extraction, select Slack in AI sync → Knowledge after saving. Only the selected
                history goes to Knowledge. Mentions are optional.
              </p>
            </>
          )}
        </div>
      )}
      {history && (
        <Field className="line ic-setup-option">
          <Checkbox
            checked={options.fields[0]}
            disabled={pending}
            onChange={() =>
              change({
                ...options,
                fields: options.fields[0] ? [false, false, false] : [true, true, true],
                targets: ['My tasks'],
              })
            }
          />
          Also import mentions to My tasks
        </Field>
      )}
      {!historyOnly && (
        <div className="gh-options">
          {groups.map((group) =>
            history && group === 'targets' ? null : (
              <div
                key={group}
                role="group"
                className="ic-setup-group"
                aria-label={group === 'fields' ? 'Data to sync' : 'Show in Span'}
              >
                <h3>{group === 'fields' ? 'Data to sync' : 'Show in Span'}</h3>
                {app[group].map((value, i) =>
                  history && (group === 'targets' || i === 0) ? null : (
                    <Field key={value} className="line ic-setup-option">
                      <Checkbox
                        disabled={pending}
                        checked={group === 'fields' ? options.fields[i] : options.targets.includes(value)}
                        onChange={(e) =>
                          change(
                            group === 'fields'
                              ? {
                                  ...options,
                                  fields: options.fields.map((v, j) => (i === j ? e.target.checked : v)),
                                }
                              : {
                                  ...options,
                                  targets: e.target.checked
                                    ? [...options.targets, value]
                                    : options.targets.filter((t) => t !== value),
                                },
                          )
                        }
                      />
                      {value}
                    </Field>
                  ),
                )}
                {group === 'fields' && app.id === 'notion' && (
                  <Field className="line ic-setup-option">
                    <Checkbox
                      disabled={pending}
                      checked={!!options.notionPageText}
                      onChange={(e) => change({ ...options, notionPageText: e.target.checked })}
                    />
                    Page text
                  </Field>
                )}
              </div>
            ),
          )}
        </div>
      )}
      {!historyOnly && (!hasData || !options.targets.length) && (
        <p role="alert">Choose a data type and destination.</p>
      )}
      <div className="line gh-submit">
        <small className="line">
          <LockKeyhole /> Credentials stay in macOS Keychain.
        </small>
        {status.connected && (
          <Button variant="action" className="gh-secondary" disabled={pending} onClick={cancel}>
            Cancel
          </Button>
        )}
        <MotionButton
          variant="primary"
          whileTap={whileTap}
          transition={transition}
          disabled={!status.configured || !valid || pending}
          onClick={() => {
            save(setup)
            enter('')
          }}
        >
          {pending
            ? 'Working…'
            : status.connected
              ? 'Save and sync'
              : label
                ? 'Connect ' + app.name
                : app.id === 'datadog'
                  ? 'Connect Datadog'
                  : 'Continue with Google'}
        </MotionButton>
      </div>
    </motion.div>
  )
}
