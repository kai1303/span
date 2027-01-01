import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useState } from 'react'
import { ArrowUpRight, ChevronDown } from 'lucide-react'
import { Button, Collapse, Select, Tooltip } from '../../design-system/primitives'
import {
  claimRelation,
  type Claim,
  type Knowledge,
  type KnowledgeChange,
  type KnowledgeGap,
} from './knowledge'
import { conceptId, type Entry } from './knowledgeMap'

export function ConfidenceDetail({ claim }: { claim: Claim }) {
  const c = claim.confidence
  if (!c) return null
  if (claim.conflict) return <small>Confidence 0/100 · Resolve conflicting evidence first.</small>
  return (
    <small>
      Confidence {c.score}/100 · {c.providers} {c.providers === 1 ? 'app' : 'apps'} +{c.support} · Observation
      recency +{c.recency} · Source link +{c.citation} · Human approval +{c.review}
    </small>
  )
}

const labels = {
  owner: 'Missing owner',
  dependency: 'No dependency linked',
  decision: 'No decision linked',
  corroboration: 'Single source app',
  evidence: 'Decision lacks evidence',
}
const sources = { slack: 'Slack', googlemeet: 'Google Meet' }
type Props = {
  state: Knowledge
  entries: Map<string, Entry>
  busy: boolean
  change: (request: KnowledgeChange) => Promise<boolean>
  inspect: (id: string) => void
  review: (c?: Claim) => void
}
export function KnowledgeCoverage({ state, entries, busy, change, inspect, review }: Props) {
  const [expanded, expand] = useState(false)
  const [kind, select] = useState('all')
  const [limit, show] = useState(6)
  const { last, next, selection, automatic } = state
  const active = !!(automatic && selection && next)
  const claims = new Map(state.claims.map((c) => [c.id, c]))
  const gaps = (state.gaps ?? []).flatMap((g) => {
    const claim = g.claim ? claims.get(g.claim) : undefined
    const entry = g.record
      ? entries.get(g.record)
      : g.concept
        ? entries.get(conceptId(...g.concept))
        : undefined
    const title = claim ? [claim.subject, claimRelation(claim), claim.object].join(' ') : entry?.label
    return title ? [{ ...g, claim, entry, title }] : []
  })
  const rows = gaps.filter((g) => kind === 'all' || g.kind === kind)
  const waiting = selection?.waiting
    ?.filter((id) => !state.available.some((s) => s.id === id))
    .map((id) => sources[id])
  const stale = selection?.sources.filter(
    (s) => !state.available.some((a) => s.binding === a.binding && s.id === a.id),
  )
  const status = last?.error
    ? 'Check failed'
    : active
      ? 'Automatic checks on'
      : selection
        ? 'Automatic checks off'
        : 'No sources selected'
  const check = () =>
    selection &&
    active &&
    change({ method: 'POST', path: '/runs', body: { selection, schedule: true, automatic: true } })
  return (
    <div className="kq-coverage">
      <Button
        variant="quiet"
        className="line kq-heading"
        aria-expanded={expanded}
        onClick={() => expand(!expanded)}
      >
        <TwoToneIcon {...workspaceGlyphs.search} size="auto" />
        <span>Knowledge gaps · {gaps.length}</span>
        <small className="end">{status}</small>
        <ChevronDown />
      </Button>
      {!!waiting?.length && <small>Waiting for {waiting.join(' and ')} to connect.</small>}
      {!!stale?.length && <small role="status">A source changed. Review your selection.</small>}
      <Collapse open={expanded}>
        <div className="kq-coverage-body">
          <small>
            These are questions to check against your selected sources. Some work may have no dependencies or
            decisions.
          </small>
          <div className="line">
            <Select
              label="Filter knowledge gaps"
              value={kind}
              options={[
                { value: 'all', label: 'All gaps · ' + gaps.length },
                ...(Object.keys(labels) as KnowledgeGap['kind'][]).map((k) => ({
                  value: k,
                  label: labels[k] + ' · ' + gaps.filter((g) => g.kind === k).length,
                })),
              ]}
              onChange={(v) => {
                select(v)
                show(6)
              }}
            />
            <Button variant="quiet" className="end" onClick={() => review()}>
              Review sources
              <ArrowUpRight />
            </Button>
            {active && (
              <Tooltip
                variant="action"
                disabled={busy || !!stale?.length}
                hint="Check selected excerpts now using your scheduled agent. This can use provider quota."
                onClick={() => void check()}
              >
                Check now
              </Tooltip>
            )}
          </div>
          {!rows.length && (
            <small role="status">
              {gaps.length
                ? 'No gaps in this category.'
                : entries.size
                  ? 'No open gaps detected in the available evidence.'
                  : 'Add work or connect a source to start checking.'}
            </small>
          )}
          {rows.slice(0, limit).map((g) => (
            <Button
              className="line kq-gap"
              variant="quiet"
              key={g.kind + ':' + (g.claim?.id ?? g.entry?.id)}
              onClick={() => (g.claim ? review(g.claim) : inspect(g.entry!.id))}
            >
              <span>{g.title}</span>
              <small className="end">
                {labels[g.kind]}
                {g.claim?.confidence && ' · ' + g.claim.confidence.score + '/100'}
              </small>
              <ArrowUpRight />
            </Button>
          ))}
          {rows.length > limit && (
            <Button variant="quiet" onClick={() => show(limit + 10)}>
              Show more gaps
            </Button>
          )}
          {last && !last.error && (
            <small role="status">
              Last check · {new Date(last.at * 1000).toLocaleString()} · {last.targeted ?? 0}{' '}
              {last.targeted === 1 ? 'excerpt' : 'excerpts'} checked for gaps · {last.added ?? 0} new{' '}
              {last.added === 1 ? 'link' : 'links'}
            </small>
          )}
        </div>
      </Collapse>
    </div>
  )
}
