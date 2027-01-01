import { loadingConnection } from './appConnections'
import { ConnectionStatus } from './ConnectionStatus'
import { personalIntegrations } from './identity'
import { useEffect, useState, useRef } from 'react'
import { motion } from 'motion/react'
import { RefreshCw, ArrowUpRight, Check, Unplug } from 'lucide-react'
import {
  Field,
  MotionButton,
  Anchor,
  Checkbox,
  ConfirmDialog,
  Button,
  useControlMotion,
} from '../../design-system'
import { IntegrationLogo } from './IntegrationLogo'
import { example } from './repository'
import { command, status, type Status } from './calendarClient'

const date = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
export function useCalendarIntegration() {
  const [data, show] = useState<Status>()
  const [draft, choose] = useState<string[]>()
  const [loading, busy] = useState(false)
  const [offline, setOffline] = useState(false)
  const [error, fail] = useState('')
  const [confirm, ask] = useState(false)
  const [url, login] = useState('')
  const { reveal, interactive, reduced, transition } = useControlMotion()
  const serial = useRef(0)
  async function load() {
    const request = ++serial.current
    try {
      const current = await status()
      if (serial.current === request) {
        setOffline(false)
        show(current)
        if (!current.busy) login('')
        if (!current.connected) choose(undefined)
      }
    } catch (e) {
      if (serial.current === request) setOffline(true)
    }
  }
  useEffect(() => {
    if (example) return
    void load()
    const timer = setInterval(load, data?.busy ? 1500 : 15000)
    window.addEventListener('focus', load)
    return () => {
      serial.current++
      clearInterval(timer)
      window.removeEventListener('focus', load)
    }
  }, [data?.busy])
  const selected = draft ?? data?.selected ?? []
  const pending = loading || data?.busy
  async function run(action: Parameters<typeof command>[1], paused = false) {
    if (!data || pending) return
    fail('')
    busy(true)
    const tab = action === 'connect' ? window.open('about:blank', '_blank') : null
    if (tab) tab.opener = null
    try {
      const result = await command(data, action, selected, paused)
      if (result.url?.startsWith('https://accounts.google.com/')) {
        login(result.url)
        if (tab) tab.location.replace(result.url)
      }
      choose(undefined)
      ask(false)
    } catch (e) {
      tab?.close()
      fail((e as Error).message)
    } finally {
      await load()
      busy(false)
    }
  }
  const state = example
    ? 'Example'
    : offline
      ? 'Unavailable'
      : !data
        ? loadingConnection
        : data.busy
          ? data.connected
            ? 'Syncing…'
            : 'Waiting for Google…'
          : !data.connected
            ? data.configured
              ? 'Not connected'
              : 'Setup required'
            : data.blocked
              ? 'Reconnect required'
              : data.paused
                ? 'Paused'
                : data.error
                  ? 'Needs attention'
                  : 'Connected'
  const latest = data?.history.find((h) => h.stats && data.selected.includes(h.calendar))
  const details = example ? (
    <div className="em-integrations">
      <p>Connections are disabled in the example workspace.</p>
      <Anchor className="pill" href={personalIntegrations}>
        Open personal workspace
      </Anchor>
    </div>
  ) : (
    <motion.div {...reveal} className="em-integrations">
      <div className="line em-sync-title">
        <IntegrationLogo id="googlecalendar" />
        <h2>Calendar sync</h2>
        <motion.small key={state} {...reveal} role="status" className="line end">
          {data?.busy ? (
            <motion.span
              animate={reduced ? {} : { rotate: 360 }}
              transition={{ duration: 1, ease: 'linear', repeat: Infinity }}
            >
              <RefreshCw />
            </motion.span>
          ) : state === 'Connected' ? (
            <Check />
          ) : null}
          <ConnectionStatus state={state} />
        </motion.small>
      </div>
      <p>
        Show events, guests, descriptions, locations and conference links on Home and Calendar. Imports are
        read-only. Publishing a meeting asks for separate permission. Your notes stay in Span.
      </p>
      {(error || data?.error) && <p role="alert">{error || data?.error}</p>}
      {offline && (
        <>
          <p role="alert">Could not refresh the Google Calendar connection.</p>
          <Button
            variant="pill"
            onClick={() => {
              fail('')
              void load()
            }}
          >
            Retry
          </Button>
        </>
      )}
      {data && !data.connected && (
        <>
          {!data.configured ? (
            <p>
              Install a Google Desktop OAuth client as{' '}
              <code>~/Library/Application Support/Workspace-EM/google-calendar.json</code> and reload.
            </p>
          ) : null}
          {url ? (
            <Anchor className="pill" href={url} target="_blank" rel="noreferrer">
              Continue to Google <ArrowUpRight />
            </Anchor>
          ) : (
            <MotionButton
              {...interactive}
              variant="primary"
              disabled={!data.configured || pending}
              onClick={() => run('connect')}
            >
              Connect Google Calendar
            </MotionButton>
          )}
        </>
      )}
      {data?.connected && (
        <>
          <div className="line em-sync-actions">
            <MotionButton
              {...interactive}
              variant="pill"
              disabled={pending || data.blocked || !data.selected.length || !!draft}
              onClick={() => run('sync')}
            >
              <RefreshCw /> Sync now
            </MotionButton>
            <Button
              variant="quiet"
              disabled={pending || data.blocked || !!draft || !data.selected.length}
              onClick={() => run('update', !data.paused)}
            >
              {data.paused ? 'Resume' : 'Pause'}
            </Button>
            <MotionButton
              variant="pill"
              className="end em-disconnect"
              whileTap={pending || reduced ? undefined : { scale: 0.97 }}
              transition={transition}
              disabled={pending}
              onClick={() => {
                fail('')
                ask(true)
              }}
            >
              <Unplug aria-hidden /> Disconnect
            </MotionButton>
          </div>
          <div className="em-sync-group">
            <h3>Calendars</h3>
            <p>
              Select up to 12 calendars. Sync covers the past and next 90 days and checks for changes every 5
              minutes while the API runs.
            </p>
            {data.calendars.map((c) => (
              <Field className="line em-sync-row" key={c.id}>
                <Checkbox
                  checked={selected.includes(c.id)}
                  disabled={pending || data.blocked || (!selected.includes(c.id) && selected.length >= 12)}
                  onChange={(e) =>
                    choose(e.target.checked ? [...selected, c.id] : selected.filter((id) => id !== c.id))
                  }
                />
                <span className="clip">{c.summary}</span>
                {c.primary && <small className="end">Primary</small>}
              </Field>
            ))}
            {!data.calendars.length && <p>No readable calendars were found.</p>}
            {draft && (
              <div className="line em-sync-actions">
                <Button variant="primary" disabled={pending} onClick={() => run('update', data.paused)}>
                  {selected.length && !data.paused ? 'Save and sync' : 'Save selection'}
                </Button>
                <Button variant="quiet" disabled={pending} onClick={() => choose(undefined)}>
                  Cancel
                </Button>
              </div>
            )}
          </div>
          <div className="em-sync-group">
            <h3>Sync history</h3>
            <p>
              {latest ? 'Last success ' + date(latest.at) : 'No completed sync yet.'}{' '}
              {data.next > 0 && !data.paused && !data.blocked && data.selected.length
                ? ' · Next check ' + date(data.next)
                : ''}
            </p>
            {data.history.map((h, i) => (
              <div className="line em-sync-row" key={i}>
                <div className="em-sync-result">
                  <span className="clip">
                    {data.calendars.find((c) => c.id === h.calendar)?.summary || h.calendar}
                  </span>
                  <small>
                    {h.error ??
                      (h.stats?.full ? 'Full' : 'Incremental') +
                        ' · ' +
                        h.stats?.fetched +
                        ' fetched · ' +
                        h.stats?.changed +
                        ' changed · ' +
                        h.stats?.total +
                        ' events'}
                  </small>
                </div>
                <small className="end">
                  {date(h.at)} · {h.duration_ms} ms
                </small>
              </div>
            ))}
          </div>
        </>
      )}
      {confirm && (
        <ConfirmDialog
          title="Disconnect Google Calendar?"
          action="Disconnect"
          pendingLabel="Disconnecting…"
          onCancel={() => ask(false)}
          onConfirm={() => void run('disconnect')}
          pending={loading}
          disabled={data?.busy}
          error={error}
        >
          Syncing will stop and imported events will be hidden. Span removes the local refresh token and
          keeps your sync history. You can also revoke access in your Google Account.
        </ConfirmDialog>
      )}
    </motion.div>
  )
  return {
    state,
    connected: !!data?.connected,
    details,
    busy: loading,
    syncing: !!data?.connected && !!data.busy,
  }
}
