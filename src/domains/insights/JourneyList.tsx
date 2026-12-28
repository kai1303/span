import { useState } from 'react'
import { ChevronDown, ChevronRight, ArrowUpRight } from 'lucide-react'
import { Button, Anchor } from '../../design-system'
import { example } from '../workspace/repository'
import { timestamp } from '../operations/domain'
import type { SummaryProps } from '../contracts'
import { elapsed, type Journey } from './flowTypes'

export function JourneyList({ rows, view }: { rows: Journey[]; view: SummaryProps }) {
  const [expanded, pick] = useState('')
  const [limit, show] = useState(8)
  return (
    <div className="fi-list">
      {rows.map((j, i) => {
        if (i >= limit) return null
        const pr = j.pr
        const active = expanded === j.id
        return (
          <div key={j.id} className="fi-journey">
            <Button className="line fi-row" aria-expanded={active} onClick={() => pick(active ? '' : j.id)}>
              {active ? <ChevronDown /> : <ChevronRight />}
              <span className="clip">
                {j.id} · {pr.title}
              </span>
              <small className="end">
                {pr.waiting
                  ? 'Waiting ' + elapsed(j.pending)
                  : 'Pickup ' + elapsed(j.pickup) + ' · Release ' + elapsed(j.deploy)}
              </small>
            </Button>
            {active && (
              <div className="fi-detail">
                <div className="line fi-wrap">
                  <strong>{pr.title}</strong>
                  {!example && (
                    <Anchor
                      className="line"
                      target="_blank"
                      rel="noreferrer"
                      href={'https://github.com/' + pr.repo + '/pull/' + pr.number}
                    >
                      GitHub
                      <ArrowUpRight />
                    </Anchor>
                  )}
                </div>
                {j.tasks.map((t) => (
                  <Button key={t.row.id} variant="quiet" onClick={() => view.open(t.row)}>
                    {t.row.title} · First seen {t.opened != null ? timestamp(t.opened) : '—'}
                  </Button>
                ))}
                {!j.tasks.length && <small>No linked task</small>}
                <div className="fi-events">
                  {(
                    [
                      ['Opened', pr.created],
                      ['Requested', pr.requested ?? pr.pending],
                      ['First review', pr.first],
                      ['Approved', pr.approved],
                      ['Merged', pr.merged],
                    ] as const
                  ).map(([name, at]) => (
                    <div key={name}>
                      <small>{name}</small>
                      {at == null ? '—' : timestamp(at * 1000)}
                    </div>
                  ))}
                  <div>
                    <small>Production</small>
                    {j.release ? timestamp(j.release.deployment!.at) : '—'}
                  </div>
                </div>
                <div>
                  Review {elapsed(j.review)} · Approval to merge {elapsed(j.merge)} · Changes requested{' '}
                  {pr.changes}
                  {pr.partial ? ' or more · Partial timeline' : ''}
                </div>
                {j.release && (
                  <Button variant="quiet" onClick={() => view.open(j.release!)}>
                    Deployment {j.release.title} · {j.release.deployment?.revision} · Lead {elapsed(j.lead)}
                  </Button>
                )}
              </div>
            )}
          </div>
        )
      })}
      {rows.length > limit && (
        <Button variant="quiet" onClick={() => show(limit + 12)}>
          Show more ({rows.length - limit})
        </Button>
      )}
      {!rows.length && <small>No matching pull requests</small>}
    </div>
  )
}
