import { useEffect, useState } from 'react'
import { ArrowUpRight, ListFilterPlus } from 'lucide-react'
import { Anchor, Button, Modal } from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import type { BriefingModel } from './useBriefing'
import { compareHome, type Update } from './visitChanges'
import { lastHomeVisit, rememberHome } from '../repository'

export function HomeChanges({
  items,
  briefing,
  today,
  open,
}: {
  items: RecordItem[]
  briefing: BriefingModel
  today: string
  open: (row: RecordItem) => void
}) {
  const [previous] = useState(lastHomeVisit)
  const [visible, show] = useState(false)
  const [result, set] = useState<{
    items: RecordItem[]
    claims: BriefingModel['claims']
    updates: Update[]
    limited: boolean
    saved: boolean
  }>()
  const [failed, fail] = useState(false)
  const { claims, missing } = briefing
  useEffect(() => {
    if (!claims || missing?.length || document.hidden) return
    let canceled = false
    const at = Date.now()
    void compareHome(items, claims, today, at, previous)
      .then(({ visit, updates }) => {
        if (canceled || document.hidden) return
        set({
          items,
          claims,
          updates,
          limited: visit.limited || !!previous?.limited,
          saved: rememberHome(visit),
        })
        fail(false)
      })
      .catch(() => {
        if (!canceled) fail(true)
      })
    return () => {
      canceled = true
    }
  }, [claims, items, today, previous, missing])
  const current = result?.items === items && result.claims === claims ? result : undefined
  const count = current?.updates.length
  return (
    <>
      <Button variant="quiet" onClick={() => show(true)}>
        <ListFilterPlus /> Changes{count ? ' · ' + count : ''}
      </Button>
      {visible && (
        <Modal title="Since your last visit" size="regular" onClose={() => show(false)}>
          <div className="mg-changes">
            {missing?.length ? (
              <p>Waiting for complete evidence. Refresh the briefing to check again.</p>
            ) : failed ? (
              <p>Could not compare visits in this browser.</p>
            ) : !current ? (
              <p>Checking for changes…</p>
            ) : (
              <>
                {!current.saved && <p>Browser storage is unavailable. This visit cannot be remembered.</p>}
                {previous ? (
                  <small>
                    Since{' '}
                    {new Date(previous.at).toLocaleString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}{' '}
                    in this browser
                  </small>
                ) : (
                  <p>
                    This is your first visit here. On your next visit, changes to decisions, owners, dates and
                    dependencies will appear here.
                  </p>
                )}
                {current.limited && (
                  <p>Partial comparison of up to 1,000 recent records and 1,000 current links.</p>
                )}
                {previous && !count && <p>No changes detected in the visible work.</p>}
                {current.updates.map(({ row, claim, title, detail }) => (
                  <div key={claim ? 'claim:' + claim.id : 'record:' + row!.id}>
                    {row ? (
                      <Button
                        variant="quiet"
                        onClick={() => {
                          show(false)
                          open(row)
                        }}
                      >
                        {title}
                        <ArrowUpRight />
                      </Button>
                    ) : (
                      <strong>{title}</strong>
                    )}
                    <small>{detail}</small>
                    {claim && (
                      <div>
                        “{claim.quote}”{' '}
                        {(/^https:\/\//i.test(claim.url) || claim.url.startsWith('#/documents/')) && (
                          <Anchor href={claim.url} rel="noreferrer" target="_blank">
                            {claim.title}
                          </Anchor>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
