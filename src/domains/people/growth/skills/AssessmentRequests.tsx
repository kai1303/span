import { useCallback, useEffect, useMemo, useState } from 'react'
import { MailPlus, RefreshCw } from 'lucide-react'
import { Button, toast } from '../../../../design-system/primitives'
import { ConfirmDialog } from '../../../../design-system/ConfirmDialog'
import type { ViewProps } from '../types'
import { period, withReview } from './assessment'
import { invitationApi } from './invitationApi'
import { compareSubmission, requestPeriods, type Invitation } from './invitations'
import { InvitationDialog } from './InvitationDialog'

type Props = Pick<ViewProps, 'person' | 'today' | 'drafts'> & {
  select: (quarter: string) => void
  rate: (quarter: string) => void
  pending: Invitation[]
  update: (rows: Invitation[]) => void
}

export function AssessmentRequests({ person, today, drafts, select, rate, pending, update }: Props) {
  const api = useMemo(() => invitationApi(person.id), [person.id])
  const [local, preview] = useState<boolean>()
  const [open, show] = useState(false)
  const [revoke, confirm] = useState<Invitation>()
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const [loadError, failed] = useState('')
  const history = person.skillReviews ?? []
  const quarters = requestPeriods(history, pending, today)
  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const result = await api.list()
        if (signal?.aborted) return
        preview(result.local)
        update(result.requests)
        failed('')
      } catch (e) {
        if (!signal?.aborted) failed((e as Error).message)
      }
    },
    [api, update],
  )
  useEffect(() => {
    if (busy || open || revoke) return
    const control = new AbortController()
    const reload = () => void refresh(control.signal)
    reload()
    window.addEventListener('focus', reload)
    const timer = pending.some((r) => !r.submitted)
      ? window.setInterval(() => {
          if (!document.hidden) reload()
        }, 30000)
      : undefined
    return () => {
      control.abort()
      window.removeEventListener('focus', reload)
      clearInterval(timer)
    }
  }, [refresh, busy, open, revoke, pending.some((r) => !r.submitted)])
  async function act(row: Invitation, remove = false) {
    wait(true)
    report('')
    try {
      const review = history.find((r) => r.quarter === row.quarter)
      if (!remove && review?.submission !== row.id) {
        if (!review) throw Error('Save your manager assessment first.')
        const data = await api.read(row.id)
        const merged = compareSubmission(review, row, data)
        const record = drafts.forRecord(person)
        record.update({ skillReviews: withReview(history, merged) })
        if (!(await record.commit())) {
          const failed = drafts.forRecord(person)
          failed.discard()
          throw Error(failed.error || 'Could not save the comparison.')
        }
        select(row.quarter)
        toast.success('Self-assessment imported')
        await api.list()
      }
      await api.remove(row.id)
      update(pending.filter((r) => r.id !== row.id))
      confirm(undefined)
    } catch (e) {
      report((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <div className="assessment-requests">
      <div className="line">
        <Button
          variant="quiet"
          disabled={busy || local === undefined || !quarters.length}
          onClick={() => show(true)}
        >
          <MailPlus /> Request self-assessment
        </Button>
        {(pending.length > 0 || error || loadError) && (
          <Button
            className="end"
            variant="quiet"
            aria-label="Refresh requests"
            disabled={busy}
            onClick={() => {
              report('')
              void refresh()
            }}
          >
            <RefreshCw />
          </Button>
        )}
      </div>
      {(error || loadError) && <p role="alert">{error || loadError}</p>}
      {pending.map((row) => {
        const review = history.find((r) => r.quarter === row.quarter)
        const rated = review && Object.values(review.ratings).some((s) => s.manager)
        const imported = review?.submission === row.id
        return (
          <div className="line request-row" key={row.id}>
            <strong>{period(row.quarter)}</strong>
            <small>
              {imported
                ? 'Imported'
                : row.submitted
                  ? 'Self-assessment submitted'
                  : 'Awaiting response · Expires ' + new Date(row.expires * 1000).toLocaleDateString()}
            </small>
            <div className="line end">
              {!row.submitted && (
                <Button variant="quiet" disabled={busy} onClick={() => confirm(row)}>
                  Revoke link
                </Button>
              )}
              {!rated && !imported ? (
                <Button variant="pill" disabled={busy} onClick={() => rate(row.quarter)}>
                  Rate independently
                </Button>
              ) : (
                row.submitted && (
                  <Button variant="primary" disabled={busy} onClick={() => void act(row)}>
                    {imported ? 'Finish import' : 'Compare ratings'}
                  </Button>
                )
              )}
            </div>
          </div>
        )
      })}
      {open && (
        <InvitationDialog
          person={person.id}
          name={person.title}
          local={!!local}
          quarters={quarters}
          create={(quarter) => api.create(quarter)}
          close={() => show(false)}
        />
      )}
      {revoke && (
        <ConfirmDialog
          title="Revoke this link?"
          action="Revoke link"
          pending={busy}
          error={error}
          onConfirm={() => void act(revoke, true)}
          onCancel={() => confirm(undefined)}
        >
          {person.title} will no longer be able to submit for {period(revoke.quarter)} using this link.
        </ConfirmDialog>
      )}
    </div>
  )
}
