import { ConnectionStatus } from './ConnectionStatus'
import { personalIntegrations } from './identity'
import { useEffect, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { ArrowUpRight, Clock3, Eye, Pause, Play, RefreshCw, SlidersHorizontal, Unplug } from 'lucide-react'
import { Anchor, Button, ConfirmDialog, MotionButton, Pill, useControlMotion } from '../../design-system'
import { catalog, type Connections } from './integrationCatalog'
import { example } from './repository'
import { IntegrationLogo } from './IntegrationLogo'
import { IntegrationSetup } from './IntegrationSetup'
import {
  connectionState,
  destinations,
  statusTone,
  setupInfo,
  type AppId,
  type RemoteApp,
  type Status,
} from './appConnections'
import { useApps, send, type Action } from './appsClient'
import { syncDate } from './githubClient'

type Props = {
  app: RemoteApp
  data?: Status
  state: string
  pending: boolean
  offline: boolean
  load: () => void
  run: (action: Action) => Promise<string>
}
function AppDetails({ app, data, state, pending, offline, load, run }: Props) {
  const [editing, edit] = useState(false)
  const [confirm, ask] = useState(false)
  const [error, fail] = useState('')
  const [url, login] = useState('')
  const {
    reveal,
    interactive: { whileTap, transition },
  } = useControlMotion()
  const disabled = pending || !!data?.busy || offline
  useEffect(() => {
    if (!data?.busy) login('')
  }, [data?.busy])
  async function submit(action: Action) {
    if (disabled || !data) return
    const auth =
      typeof action === 'object' && !data.connected && !setupInfo[app.id].label && app.id !== 'datadog'
    const tab = auth ? window.open('about:blank', '_blank') : null
    if (tab) tab.opener = null
    fail('')
    try {
      const next = await run(action)
      if (next) {
        login(next)
        if (tab) tab.location.replace(next)
      } else tab?.close()
      ask(false)
      if (typeof action === 'object' && data.connected) edit(false)
    } catch (e) {
      tab?.close()
      fail((e as Error).message)
    }
  }
  return (
    <motion.div {...reveal} className="em-integrations gh-modal">
      <div className="line em-sync-title">
        <IntegrationLogo id={app.id} />
        <h2>{app.source}</h2>
        <motion.span key={state} {...reveal} className="end" role="status">
          <Pill tone={statusTone(state)}>
            <ConnectionStatus state={state} />
          </Pill>
        </motion.span>
      </div>
      {example ? (
        <>
          <p>Connections are disabled in the example workspace.</p>
          <Anchor className="pill gh-link" href={personalIntegrations}>
            Open personal workspace
          </Anchor>
        </>
      ) : (
        <>
          <div className="line gh-meta">
            <Pill>
              <Eye /> Read-only imports
            </Pill>
            <Pill tone="accent">
              <Clock3 /> Every 15 min
            </Pill>
            {data?.connected && <small className="end">Last synced {syncDate(data.synced)}</small>}
          </div>
          {offline && (
            <div role="alert">
              Connection status unavailable.{' '}
              <Button variant="action" onClick={load}>
                Retry
              </Button>
            </div>
          )}
          {(error || data?.error) && <p role="alert">{error || data?.error}</p>}
          {url && data?.busy && (
            <Anchor className="pill gh-link" href={url} target="_blank" rel="noreferrer">
              Continue to Google <ArrowUpRight />
            </Anchor>
          )}
          {data &&
            (data.connected && !editing ? (
              <motion.div {...reveal}>
                <div className="line em-sync-actions">
                  <MotionButton
                    variant="primary"
                    whileTap={whileTap}
                    transition={transition}
                    disabled={disabled}
                    onClick={() => submit('sync')}
                  >
                    <RefreshCw /> Sync now
                  </MotionButton>
                  <Button
                    variant="pill"
                    className={data.paused ? 'gh-resume' : 'gh-pause'}
                    disabled={disabled}
                    onClick={() => submit('pause')}
                  >
                    {data.paused ? (
                      <>
                        <Play />
                        Resume
                      </>
                    ) : (
                      <>
                        <Pause />
                        Pause
                      </>
                    )}
                  </Button>
                  <Button
                    variant="pill"
                    className="end em-disconnect"
                    disabled={disabled}
                    onClick={() => {
                      fail('')
                      ask(true)
                    }}
                  >
                    <Unplug /> Disconnect
                  </Button>
                </div>
                <div className="em-sync-group gh-repositories">
                  <div className="line">
                    <h3>{data.options?.slackHistory ? 'Knowledge history' : app.source}</h3>
                    <Pill>{data.historyCount ?? data.count}</Pill>
                    <Button
                      variant="action"
                      disabled={disabled}
                      className="end gh-secondary"
                      onClick={() => edit(true)}
                    >
                      <SlidersHorizontal />
                      Edit sync
                    </Button>
                  </div>
                  {app.id === 'gmail' && (
                    <p>
                      {data.options?.email} · {data.options?.label}
                    </p>
                  )}
                  {(app.id === 'asana' || app.id === 'clickup' || app.id === 'todoist') && data.options && (
                    <p>
                      {data.options.project
                        ? (app.id === 'clickup' ? 'List ' : 'Project ') + data.options.project
                        : 'All projects'}{' '}
                      · Task titles
                    </p>
                  )}
                  {data.options?.slackHistory && (
                    <>
                      <p>
                        {[
                          ...data.options.slackHistory.channels,
                          data.options.slackHistory.threads.length
                            ? data.options.slackHistory.threads.length === 1
                              ? '1 pinned thread'
                              : data.options.slackHistory.threads.length + ' pinned threads'
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      <p>
                        Choose Slack under AI sync → Knowledge to schedule extraction. Re-select it after
                        changing channels or credentials.
                      </p>
                    </>
                  )}
                  <p>
                    {[
                      ...app.fields.filter((_, i) => data.options?.fields[i]),
                      ...(app.id === 'notion' && data.options?.notionPageText ? ['Page text'] : []),
                    ].join(' · ')}
                  </p>
                  <div className="line em-sync-actions">
                    {data.options?.targets.map((t) => (
                      <Anchor className="pill gh-link" key={t} href={'#/' + destinations[t]}>
                        View {t}
                        <ArrowUpRight />
                      </Anchor>
                    ))}
                  </div>
                </div>
              </motion.div>
            ) : (
              <IntegrationSetup
                app={app}
                status={data}
                pending={disabled}
                cancel={() => edit(false)}
                save={submit}
              />
            ))}
          {confirm && data?.connected && (
            <ConfirmDialog
              title={'Disconnect ' + app.name + '?'}
              action="Disconnect"
              pendingLabel="Disconnecting…"
              onCancel={() => ask(false)}
              onConfirm={() => void submit('disconnect')}
              pending={pending}
              disabled={offline || data.busy}
              error={error}
            >
              Span will stop syncing, remove the local credential and hide imported results. Previous
              snapshots remain in ClickHouse. You can revoke access separately in {app.name}.
            </ConfirmDialog>
          )}
        </>
      )}
    </motion.div>
  )
}

export function useAppIntegrations() {
  const { data, tag, offline, load } = useApps<Status>()
  const [saving, set] = useState<AppId>()
  const connections: Connections<ReactNode> = {}
  for (const app of catalog) {
    if (app.id === 'googlecalendar' || app.id === 'github') continue
    const id = app.id
    const status = data?.[id]
    const state = example ? 'Example' : connectionState(status, offline)
    const pending = saving === id
    async function run(action: Action) {
      if (!status || pending || status.busy || offline) return ''
      set(id)
      try {
        return await send(id, action, status, tag)
      } finally {
        await load()
        set(undefined)
      }
    }
    connections[id] = {
      connected: !!status?.connected,
      busy: pending,
      state,
      syncing: !!status?.busy,
      targets: status?.options?.targets,
      details: (
        <AppDetails
          key={id}
          app={app}
          data={status}
          state={state}
          pending={pending}
          offline={offline}
          run={run}
          load={load}
        />
      ),
    }
  }
  return connections
}
