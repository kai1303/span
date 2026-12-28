import { useState, useEffect, useRef } from 'react'
import { Button, Notice } from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import { example, endpoint } from '../../workspace/repository'
import { isContributor } from '../../workspace/identity'
import type { Task } from './model'
import type { Binding } from './provisioning'

type Job = {
  grant: { system: string; binding: Binding; owner: string; level: string }
  result: string
  message: string
  action: string
  at: number
}
type History = { jobs: Job[]; version: number; tag: string }
type Props = {
  person: RecordItem
  task: Task
  busy: boolean
  lock: (on: boolean) => void
  recordRemoval?: (result: 'Removed' | 'No access') => Promise<void>
  store?: (t: Task) => Promise<void>
}
async function read(url: string, signal: AbortSignal): Promise<History> {
  const response = await fetch(url, { cache: 'no-store', signal })
  const tag = response.headers.get('etag')
  if (!response.ok || !tag)
    throw Error('Unable to load access history. Check that the updated Span API is running.')
  return { ...(await response.json()), tag }
}
function matching(job: Job, task: Task) {
  const g = job.grant
  const b = task.access!.binding!
  return (
    g.system === task.title &&
    g.owner === task.owner &&
    g.level === task.access!.level &&
    g.binding.provider === b.provider &&
    g.binding.account === b.account &&
    g.binding.target === b.target
  )
}
export function GrantControls({ person, task, busy, lock, store, recordRemoval }: Props) {
  const url = endpoint + '/integrations/access/' + encodeURIComponent(person.id)
  const [history, set] = useState<History>()
  const [error, report] = useState('')
  const [setup, showSetup] = useState(false)
  const ref = useRef<AbortController | undefined>(undefined)
  const a = task.access!,
    b = a.binding!
  const removing = !!recordRemoval
  const enabled = !example && !isContributor
  useEffect(() => {
    if (!enabled) return
    const ctrl = new AbortController()
    ref.current = ctrl
    read(url, ctrl.signal)
      .then(set)
      .catch((e) => {
        if (!ctrl.signal.aborted) report(e.message)
      })
    return () => ctrl.abort()
  }, [enabled, url])
  if (!enabled) return <small>Provider actions are disabled in this workspace.</small>
  const last = history?.jobs.find(
    (j) => matching(j, task) && removing === ['ReviewRemoval', 'Revoke'].includes(j.action),
  )
  const allowed =
    last?.result === (removing ? 'Granted' : 'Absent') &&
    last.action === (removing ? 'ReviewRemoval' : 'Check') &&
    Date.now() - last.at < 300000 &&
    (removing || a.status !== 'Granted')
  async function recover(result: 'Removed' | 'No access') {
    if (busy || !recordRemoval) return
    lock(true)
    try {
      await recordRemoval(result)
    } catch (e) {
      report(e instanceof Error ? e.message : 'Recheck this membership.')
    } finally {
      lock(false)
    }
  }
  async function submit(action: 'Check' | 'Grant' | 'ReviewRemoval' | 'Revoke') {
    if (!history || busy || !ref.current) return
    const signal = ref.current.signal
    lock(true)
    report('')
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'If-Match': history.tag, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          person: person.title,
          version: history.version,
          grant: { system: task.title, owner: task.owner, level: a.level, binding: b },
        }),
        signal,
      })
      const data = await response.json()
      if (!response.ok) throw Error(data.title || 'Access request failed.')
      for (let i = 0; i < 100; i++) {
        await new Promise((resolve) => setTimeout(resolve, i < 3 ? 350 : 1000))
        if (signal.aborted) return
        const update = await read(url, signal)
        if (update.version === data.version && update.jobs[0]?.result === 'Running') continue
        set(update)
        const job = update.jobs[0]
        if (!job || !matching(job, task) || job.action !== action || update.version !== data.version + 1)
          throw Error('Access history changed. Reopen the system and check membership.')
        if (recordRemoval) {
          if (job.result === 'Removed' || job.result === 'Absent')
            await recordRemoval(job.result === 'Removed' ? 'Removed' : 'No access')
          return
        }
        const status =
          job.result === 'Granted'
            ? 'Granted'
            : job.result === 'Invited'
              ? 'Requested'
              : job.result === 'Absent'
                ? 'Pending'
                : undefined
        if (status && status !== a.status) await store?.({ ...task, access: { ...a, status } })
        return
      }
      throw Error('Still waiting. Reopen this system to review the result.')
    } catch (e) {
      if (!signal.aborted) report(e instanceof Error ? e.message : 'Check membership before retrying.')
    } finally {
      lock(false)
    }
  }
  return (
    <div className="ob-tasks">
      <h3>{b.provider} membership</h3>
      <small>
        {person.title} · {b.account} → {b.target} · {a.level}
      </small>
      <div>
        <Button variant="quiet" aria-expanded={setup} onClick={() => showSetup(!setup)}>
          {setup ? 'Hide token setup' : 'How to connect ' + b.provider}
        </Button>
        {setup && (
          <Notice>
            In macOS Keychain Access, add a login keychain password. Set the item name to{' '}
            <strong>local.workspace-em.google-calendar</strong> and the account to{' '}
            <strong>span-access-{b.provider.toLowerCase()}</strong>. Use a dedicated {b.provider} token as the
            password.{' '}
            {b.provider === 'GitHub'
              ? 'Use organization Members write access for a team managed directly in GitHub.'
              : b.provider === 'GitLab'
                ? 'Use an API token allowed to manage this project’s members.'
                : removing
                  ? 'Use a token allowed to list and remove members of this channel.'
                  : 'Use a token for a channel member with permission to list and invite members.'}{' '}
            Never paste tokens into access notes.
          </Notice>
        )}
      </div>
      {last && (
        <Notice>
          {last.message ||
            (
              {
                Absent: 'No membership found.',
                Invited: removing
                  ? 'An invitation is pending. Cancel it at the provider and check again.'
                  : 'Invitation or approval pending.',
                Granted: removing
                  ? 'Membership confirmed. Review this destination before removal.'
                  : 'Membership confirmed. Ask the employee to test access.',
                Removed: 'Provider confirmed removal.',
                Running: 'Request in progress.',
              } as Record<string, string>
            )[last.result]}{' '}
          <small>{new Date(last.at).toLocaleString()}</small>
        </Notice>
      )}
      {error && <Notice role="alert">{error}</Notice>}
      <div className="line ob-line">
        <Button
          variant="pill"
          disabled={busy || !history}
          onClick={() => void submit(removing ? 'ReviewRemoval' : 'Check')}
        >
          {busy ? 'Working…' : 'Check membership'}
        </Button>
        {removing && last && Date.now() - last.at < 300000 && ['Removed', 'Absent'].includes(last.result) && (
          <Button
            disabled={busy}
            variant="pill"
            onClick={() => void recover(last.result === 'Removed' ? 'Removed' : 'No access')}
          >
            Record confirmation
          </Button>
        )}
        {allowed && (
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => void submit(removing ? 'Revoke' : 'Grant')}
          >
            {removing ? 'Approve and remove' : 'Approve and grant'}
          </Button>
        )}
      </div>
      {allowed && removing && (
        <Notice>
          Remove {b.account} from {b.target} now? Span will check again after removal.
        </Notice>
      )}
      {allowed && !removing && (
        <small>
          Confirm this account belongs to {person.title} before granting access.{' '}
          {b.provider === 'GitHub' && 'GitHub may send an organization invitation by email.'}
        </small>
      )}
    </div>
  )
}
