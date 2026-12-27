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
  const {
    reveal,
    interactive: { whileTap, transition },
  } = useControlMotion()
  const atlassian = app.id === 'jira' || app.id === 'confluence'
  const { label, help } = setupInfo[app.id]
  const setup = { token: token.trim(), options }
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
        {app.id === 'gitlab' && (
          <Field>
            Project ID
            <Input
              inputMode="numeric"
              disabled={pending}
              placeholder="123456"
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
      <div className="gh-options">
        {groups.map((group) => (
          <div
            key={group}
            role="group"
            className="ic-setup-group"
            aria-label={group === 'fields' ? 'Data to sync' : 'Show in Span'}
          >
            <h3>{group === 'fields' ? 'Data to sync' : 'Show in Span'}</h3>
            {app[group].map((value, i) => (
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
            ))}
          </div>
        ))}
      </div>
      {(!options.fields.some(Boolean) || !options.targets.length) && (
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
                : 'Continue with Google'}
        </MotionButton>
      </div>
    </motion.div>
  )
}
