import { ConnectionStatus } from './ConnectionStatus'
import { isContributor, personalIntegrations } from './identity.ts'
import { loadingConnection, statusTone } from './appConnections'
import { useEffect, useRef, useState } from 'react'
import { usePullFeed } from './developmentSource'
import { motion } from 'motion/react'
import {
  ArrowUpRight,
  Check,
  Clock3,
  Eye,
  GitMerge,
  MessageSquare,
  Pause,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Unplug,
} from 'lucide-react'
import { Anchor, Button, ConfirmDialog, MotionButton, Pill, useControlMotion } from '../../design-system'
import { IntegrationLogo } from './IntegrationLogo'
import { example } from './repository'
import { command, syncDate, useGitHubResource, type Status } from './githubClient'
import { GitHubSetup } from './GitHubSetup'
import './github.css'

function label(data: Status | undefined, offline: boolean) {
  if (example) return 'Example'
  if (offline) return 'Unavailable'
  if (!data) return loadingConnection
  if (data.busy) return data.activity === 'discover' ? 'Verifying…' : 'Syncing…'
  if (!data.connected) return 'Not connected'
  if (data.error) return 'Needs attention'
  return data.paused ? 'Paused' : 'Connected'
}
type Action = Parameters<typeof command>[1]
type Props = { data: Status; pending: boolean; run: (action: Action) => void; disconnect: () => void }
function Settings({ data, pending, run, disconnect }: Props) {
  const [edit, change] = useState(false)
  const {
    interactive: { whileTap, transition },
    reveal,
  } = useControlMotion()
  const press = { whileTap, transition }
  const account = data.discovery?.viewer.login ?? data.account
  if (!account)
    return (
      <>
        <p>
          {isContributor
            ? 'Sign in with the GitHub account you want to use for IC, then verify it here.'
            : 'Use the GitHub CLI account on this computer to find repositories.'}{' '}
          You’ll choose which ones to sync. Span imports pull request data. Publishing an issue requires a
          separate confirmation in Outbox.
        </p>
        <MotionButton {...press} variant="primary" disabled={pending} onClick={() => run('verify')}>
          {data.busy ? 'Verifying…' : 'Verify GitHub account'}
        </MotionButton>
        <p>
          Need to sign in? Run{' '}
          <code>
            {isContributor && 'GH_CONFIG_DIR="$HOME/.config/span-ic/gh" '}gh auth login --hostname github.com
          </code>{' '}
          in Terminal.
        </p>
      </>
    )
  return (
    <motion.div {...reveal}>
      <div className="line gh-meta">
        <span className="clip">@{account}</span>
        <Pill>
          <Eye aria-hidden /> Read-only imports
        </Pill>
        <Pill tone="accent">
          <Clock3 aria-hidden /> Every 15 min
        </Pill>
        {data.connected && <small className="end">Last synced {syncDate(data.synced)}</small>}
      </div>
      {data.connected && !edit ? (
        <>
          <div className="line em-sync-actions">
            <MotionButton {...press} variant="primary" disabled={pending} onClick={() => run('sync')}>
              <RefreshCw /> Sync now
            </MotionButton>
            <MotionButton
              {...press}
              variant="pill"
              className={data.paused ? 'gh-resume' : 'gh-pause'}
              disabled={pending}
              onClick={() => run('pause')}
            >
              {data.paused ? (
                <>
                  <Play aria-hidden /> Resume
                </>
              ) : (
                <>
                  <Pause aria-hidden /> Pause
                </>
              )}
            </MotionButton>
            <MotionButton
              {...press}
              variant="pill"
              className="end em-disconnect"
              disabled={pending}
              onClick={disconnect}
            >
              <Unplug /> Disconnect
            </MotionButton>
          </div>
          <div className="em-sync-group gh-repositories">
            <div className="line">
              <h3>Repositories</h3>
              <Pill>{data.samples.length}</Pill>
              <Button
                variant="action"
                className="end gh-secondary"
                disabled={pending}
                onClick={() => change(true)}
              >
                <SlidersHorizontal aria-hidden /> Edit sync
              </Button>
            </div>
            {data.samples.map((s) => (
              <div className="line em-sync-row" key={s.repo}>
                <span className="clip">{s.repo}</span>
                <div className="line gh-totals">
                  {data.selection?.requests && (
                    <Pill tone={s.waiting ? 'warning' : 'neutral'}>
                      <MessageSquare aria-hidden />
                      {s.waiting} awaiting review
                    </Pill>
                  )}
                  {(data.selection?.firstReview || data.selection?.mergeTime) && (
                    <Pill tone="accent">
                      <GitMerge aria-hidden />
                      {s.merged} merged
                    </Pill>
                  )}
                </div>
              </div>
            ))}
            <div className="line em-sync-actions">
              {data.selection?.personal && isContributor && (
                <Anchor className="pill gh-link" href="#/pull-requests">
                  View pull requests <ArrowUpRight aria-hidden />
                </Anchor>
              )}
              {data.selection?.people && !isContributor && (
                <Anchor className="pill gh-link" href="#/team">
                  View People <ArrowUpRight aria-hidden />
                </Anchor>
              )}
              {data.selection?.delivery && (
                <Anchor className="pill gh-link" href="#/projects">
                  View Delivery <ArrowUpRight aria-hidden />
                </Anchor>
              )}
              {data.selection?.insights && (
                <Anchor className="pill gh-link" href="#/insights">
                  View Insights <ArrowUpRight aria-hidden />
                </Anchor>
              )}
            </div>
          </div>
        </>
      ) : (
        <GitHubSetup
          data={data}
          disabled={pending}
          refresh={() => run('verify')}
          save={run}
          cancel={() => change(false)}
        />
      )}
    </motion.div>
  )
}

export function useGitHubIntegration() {
  const { data, offline, load } = useGitHubResource('')
  const refreshPulls = usePullFeed()?.load
  const version = useRef<number>(undefined)
  useEffect(() => {
    if (!isContributor || !data) return
    if (version.current !== undefined && version.current !== data.version) void refreshPulls?.()
    version.current = data.version
  }, [data, refreshPulls])
  const [busy, setBusy] = useState(false)
  const [confirm, ask] = useState(false)
  const [error, fail] = useState('')
  const { reveal, reduced } = useControlMotion()
  const pending = busy || !!data?.busy || offline
  const state = label(data, offline)
  async function run(action: Action) {
    if (!data || pending) return
    setBusy(true)
    fail('')
    try {
      await command(data, action)
      ask(false)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      await load()
      setBusy(false)
    }
  }
  const details = example ? (
    <div className="em-integrations">
      <p>Connections are disabled in the example workspace.</p>
      <Anchor className="pill" href={personalIntegrations}>
        Open personal workspace
      </Anchor>
    </div>
  ) : (
    <motion.div {...reveal} className="em-integrations gh-modal">
      <div className="line em-sync-title">
        <IntegrationLogo id="github" />
        <h2>Pull requests</h2>
        <motion.span key={state} {...reveal} role="status" className="line end">
          <Pill tone={statusTone(state)}>
            {data?.busy ? (
              <motion.span
                className="line"
                animate={reduced ? {} : { rotate: 360 }}
                transition={{ duration: 1, ease: 'linear', repeat: Infinity }}
              >
                <RefreshCw />
              </motion.span>
            ) : state === 'Connected' ? (
              <Check />
            ) : null}
            <ConnectionStatus state={state} />
          </Pill>
        </motion.span>
      </div>
      {offline && (
        <div role="alert">
          Could not refresh GitHub.{' '}
          <Button variant="pill" onClick={load}>
            Retry
          </Button>
        </div>
      )}
      {(error || data?.error) && <p role="alert">{error || data?.error}</p>}
      {data && (
        <Settings
          key={JSON.stringify([data.discovery?.viewer.id ?? data.accountId, data.selection])}
          data={data}
          pending={pending}
          run={run}
          disconnect={() => {
            fail('')
            ask(true)
          }}
        />
      )}
      {confirm && data?.connected && (
        <ConfirmDialog
          title="Disconnect GitHub?"
          action="Disconnect"
          pendingLabel="Disconnecting…"
          onCancel={() => ask(false)}
          onConfirm={() => void run('disconnect')}
          pending={busy}
          disabled={data.busy || offline}
          error={error}
        >
          Syncing will stop and GitHub results will disappear from Span. Previous snapshots remain in
          ClickHouse. GitHub CLI stays signed in.
        </ConfirmDialog>
      )}
    </motion.div>
  )
  const settings = data?.selection
  const targets = settings
    ? [
        ...(settings.personal && isContributor ? ['Home'] : []),
        ...(settings.delivery ? ['Delivery'] : []),
        ...(settings.insights ? ['Insights'] : []),
      ]
    : undefined
  return { details, state, busy, targets, connected: !!data?.connected, syncing: !!data?.busy }
}
