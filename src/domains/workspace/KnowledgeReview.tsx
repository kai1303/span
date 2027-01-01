import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, Check, ChevronDown, Clock3, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { Anchor, Button, Collapse, EmptyState, Tooltip } from '../../design-system/primitives'
import type { RecordItem } from '../../workspace'
import { agentNames } from './agents'
import { IntegrationLogo } from './IntegrationLogo'
import { ConfidenceDetail } from './KnowledgeCoverage'
import { KnowledgeSources } from './KnowledgeSources'
import {
  claimRelation,
  knowledgeNames,
  validity,
  type Claim,
  type Knowledge,
  type KnowledgeChange,
} from './knowledge'
import './knowledge-review.css'

const names = { ...knowledgeNames, slack: 'Slack mentions', googlemeet: 'Google Meet transcripts' }
const time = (at: number) =>
  new Date(at * 1000).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })

type Props = {
  initialId?: string
  items: RecordItem[]
  state: Knowledge
  busy: boolean
  extracting: boolean
  footer: HTMLDivElement | null
  refresh: () => void
  change: (request: KnowledgeChange) => Promise<boolean>
}

function LinkRow({
  claim,
  expanded,
  busy,
  toggle,
  review,
}: {
  claim: Claim
  expanded: boolean
  busy: boolean
  toggle: () => void
  review: (approve: boolean) => void
}) {
  const detailId = useId()
  return (
    <article className="kn-link">
      <Button className="kn-summary" aria-expanded={expanded} aria-controls={detailId} onClick={toggle}>
        {claim.app === 'documents' ? (
          <TwoToneIcon {...workspaceGlyphs.documents} size={16} />
        ) : (
          <IntegrationLogo id={claim.app} />
        )}
        <span className="kn-copy">
          <span className="kn-relation">
            <strong>{claim.subject}</strong> {claimRelation(claim)} <strong>{claim.object}</strong>
          </span>
          {claim.conflict ? (
            <small>Conflicting evidence</small>
          ) : claim.temporalStatus ? (
            <small>{validity(claim)}</small>
          ) : null}
          <small>
            {claim.confidence && 'Confidence ' + claim.confidence.score + '/100 · '}
            {claim.automatic && 'Automatic · '}
            {claim.app === 'slack' && /^(Message|Reply) · /.test(claim.title)
              ? 'Slack'
              : names[claim.app]} · {claim.title}
          </small>
        </span>
        <ChevronDown className="kn-chevron" aria-hidden />
      </Button>
      <div id={detailId}>
        <Collapse open={expanded}>
          <div className="kn-evidence">
            <blockquote>“{claim.quote}”</blockquote>
            <ConfidenceDetail claim={claim} />
            {claim.conflict && (
              <small>
                Conflicting assignments or aliases. Dismiss the incorrect evidence to resolve this.
              </small>
            )}
            {claim.canonicalSubject && (
              <small>
                {claim.subject} → {claim.canonicalSubject}
              </small>
            )}
            {claim.canonicalObject && (
              <small>
                {claim.object} → {claim.canonicalObject}
              </small>
            )}
            <small>First observed {new Date(claim.observedAt * 1000).toLocaleDateString()}</small>
            {claim.definition && (
              <small>
                {claim.definition.builtin ? (
                  'Built-in · ' + claim.definition.description
                ) : (
                  <>
                    {claim.pattern?.from} → {claim.pattern?.to} · v{claim.definition.version} ·{' '}
                    {claim.definition.description}
                  </>
                )}
              </small>
            )}
            {claim.approved && (
              <small>
                {claim.subjectId && claim.objectId
                  ? 'Linked to records'
                  : claim.pattern
                    ? 'Source-backed evidence'
                    : 'Quoted evidence only'}
              </small>
            )}
            <div className="kn-actions">
              {claim.url && (
                <Anchor href={claim.url} rel="noreferrer" target="_blank">
                  Open source <ArrowUpRight aria-hidden />
                </Anchor>
              )}
              <div className="line">
                <Button variant="quiet" disabled={busy} onClick={() => review(false)}>
                  {claim.approved ? 'Remove link' : 'Dismiss'}
                </Button>
                {!claim.approved && !claim.conflict && (
                  <Button variant="primary" disabled={busy} onClick={() => review(true)}>
                    <Check />
                    Approve link
                  </Button>
                )}
              </div>
            </div>
          </div>
        </Collapse>
      </div>
    </article>
  )
}

export function KnowledgeReview(props: Props) {
  const { state, busy, extracting, change, footer, refresh } = props
  const { selection, last, next, claims } = state
  const [configure, show] = useState(false)
  const [approved, filter] = useState(() => !!claims.find((c) => c.id === props.initialId)?.approved)
  const [active, select] = useState<string | null | undefined>(props.initialId)
  const [notice, report] = useState('')
  const [timeline, setTimeline] = useState(false)
  const dated = claims
    .filter((c) => c.approved && c.temporalStatus)
    .sort((a, b) => (b.validFrom ?? b.validUntil ?? '').localeCompare(a.validFrom ?? a.validUntil ?? ''))
  const history = timeline && dated.length > 0
  const links = history ? dated : claims.filter((c) => c.approved === approved)
  const current = active === null ? null : (links.find((c) => c.id === active) ?? links[0])
  const root = useRef<HTMLDivElement>(null)
  const focusNext = useRef(!!props.initialId)
  useLayoutEffect(() => {
    if (!focusNext.current || busy) return
    focusNext.current = false
    const panel = root.current
    const next =
      panel?.querySelector<HTMLElement>('.kn-summary[aria-expanded=true]') ??
      panel?.querySelector<HTMLElement>('.kn-head button')
    next?.focus({ preventScroll: true })
    next?.scrollIntoView({ block: 'nearest' })
  }, [busy, current, configure, notice])
  async function review(claim: Claim, approve: boolean) {
    const index = links.indexOf(claim)
    if (await change({ method: 'PATCH', path: `/claims/${claim.id}`, body: { approve } })) {
      focusNext.current = true
      select((links[index + 1] ?? links[index - 1])?.id)
      report(approve ? 'Link approved.' : claim.approved ? 'Link removed.' : 'Link dismissed.')
    }
  }
  function switchView(settings: boolean, reviewed: boolean) {
    if (settings !== configure) focusNext.current = true
    show(settings)
    setTimeline(false)
    filter(reviewed)
    select(undefined)
    report('')
  }
  return (
    <div className="kn-review" ref={root}>
      {last?.error && !extracting && (
        <div className="ai-warning" role="alert">
          {last.error}
        </div>
      )}
      {!selection || configure ? (
        <KnowledgeSources {...props} close={(started) => switchView(false, started ? false : approved)} />
      ) : (
        <>
          <div className="kn-head">
            <h2>{history ? 'Timeline' : approved ? 'Approved links' : 'Proposed links'}</h2>
            <div className="line">
              {dated.length > 0 && (
                <Button
                  variant="quiet"
                  aria-pressed={history}
                  onClick={() => {
                    setTimeline(!history)
                    select(undefined)
                    report('')
                  }}
                >
                  <Clock3 />
                  {history ? 'Back to links' : 'Timeline'}
                </Button>
              )}
              {!history && (
                <Button variant="action" onClick={() => switchView(false, !approved)}>
                  {approved ? 'View proposed' : 'View approved'}
                </Button>
              )}
            </div>
          </div>
          {!links.length && (
            <EmptyState variant="compact" className="kn-empty">
              {extracting
                ? 'Checking sources…'
                : approved
                  ? 'No approved links yet.'
                  : 'No links awaiting review.'}
            </EmptyState>
          )}
          {links.map((claim) => (
            <LinkRow
              key={claim.id}
              claim={claim}
              expanded={claim === current}
              toggle={() => select(claim === current ? null : claim.id)}
              busy={busy}
              review={(approve) => review(claim, approve)}
            />
          ))}
          <div className="kn-run">
            <div>
              <small>
                <span className="kn-feedback" role="status">
                  {notice}
                  {notice && ' '}
                </span>
                {[
                  agentNames[selection.agent],
                  ...selection.sources.map((s) => knowledgeNames[s.id]),
                  selection.allDocuments
                    ? 'All eligible documents'
                    : selection.documents.length
                      ? selection.documents.length +
                        (selection.documents.length === 1 ? ' document' : ' documents')
                      : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              {selection.waiting?.map((id) => (
                <small key={id}>
                  {names[id]} ·{' '}
                  {state.available.some((s) => s.id === id)
                    ? 'Ready for the next run'
                    : 'Waiting for connection'}
                </small>
              ))}
              {last && !extracting && !last.error && (
                <small>
                  Last run · {time(last.at)} · {last.processed}{' '}
                  {last.processed === 1 ? 'excerpt' : 'excerpts'} checked · {last.added} new{' '}
                  {last.added === 1 ? 'link' : 'links'}
                  {!!last.targeted && ' · ' + last.targeted + ' checked for gaps'}
                  {!!last.revisited && ' · ' + last.revisited + ' revisited'}
                  {last.remaining &&
                    (state.automatic && next
                      ? ' · Continuing automatically.'
                      : ' · More content remains for the next run.')}
                </small>
              )}
            </div>
            <Tooltip
              variant="quiet"
              hint="Refresh"
              aria-label="Refresh"
              disabled={busy}
              onClick={() => {
                report('')
                refresh()
              }}
            >
              <RefreshCw />
            </Tooltip>
          </div>
          {footer &&
            createPortal(
              <>
                <div className="kn-schedule">
                  <TwoToneIcon {...workspaceGlyphs.time} size="auto" />
                  <div>
                    <span>{next ? 'Every 4 hours' : 'Schedule off'}</span>
                    {next && <small>Next run · {time(next)}</small>}
                  </div>
                  {next && (
                    <Button
                      variant="quiet"
                      disabled={busy}
                      onClick={async () => {
                        if (await change({ method: 'DELETE', path: '/schedule' })) report('Schedule paused.')
                      }}
                    >
                      Pause schedule
                    </Button>
                  )}
                </div>
                <Button variant="action" disabled={busy} onClick={() => switchView(true, approved)}>
                  <SlidersHorizontal />
                  Choose sources
                </Button>
              </>,
              footer,
            )}
        </>
      )}
    </div>
  )
}
