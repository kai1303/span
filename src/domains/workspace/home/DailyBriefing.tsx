import { useMemo, useState } from 'react'
import {
  ArrowUpRight,
  CalendarClock,
  ChevronDown,
  GitPullRequest,
  MessageCircle,
  RefreshCw,
  Sparkles,
  Database,
  TriangleAlert,
  UserRoundCog,
} from 'lucide-react'
import { motion } from 'motion/react'
import { useControlMotion } from '../../../design-system/motion'
import type { BriefingSources } from './briefingSources'
import { example } from '../repository'
import { parseDay } from '../../../design-system/dates'
import { Anchor, Button, Collapse, Panel, Tooltip } from '../../../design-system/primitives'
import type { SummaryProps } from '../../contracts'
import { dayLabel } from './Panel'
import type { Claim } from '../knowledge'
import type { BriefingModel } from './useBriefing'
import { ImpactDetails, RecoveryActions } from './ImpactDetails'
import { impactSummary, signalEvidence } from './impactAnalysis'
import { WhatIf } from './WhatIf'
import { ActionHistory } from '../ActionHistory'
import { managementOverview, exposurePaths } from './management'
import { HomeChanges } from './HomeChanges'
import { ImpactMap } from './ImpactMap'
import './briefing.css'
import './management.css'

const icons = {
  Risk: TriangleAlert,
  Ownership: UserRoundCog,
  Decision: GitPullRequest,
  Commitment: CalendarClock,
}
const apps = { slack: 'Slack', googlemeet: 'Google Meet', documents: 'Span' }
type Props = Pick<SummaryProps, 'items' | 'today' | 'open'> & {
  management?: boolean
  briefing: BriefingModel
  askGraph?: (prompt: string) => void
}
export function DailyBriefing({ items, today, open, askGraph, briefing, management }: Props) {
  const { groups, missing, refresh } = briefing
  const [expanded, expand] = useState<string>()
  const [all, showAll] = useState(false)
  const [details, showDetails] = useState<boolean>()
  const { update } = useControlMotion()
  const count = groups.reduce((n, g) => n + g.items.length, 0)
  const sources = briefing.checks?.sources
  const empty = !items.length && !count && !briefing.followups
  const showSources = details ?? empty
  const summary = groups.flatMap((g) => g.items.slice(0, 1))
  const overview = useMemo(
    () =>
      management
        ? managementOverview(
            groups.flatMap((g) => g.items),
            today,
            briefing.preferences.followups,
          )
        : undefined,
    [groups, today, management, briefing.preferences],
  )
  const flow = useMemo(() => overview && exposurePaths(overview.priorities), [overview])
  const priorities = overview?.priorities.slice(0, 4)
  const rows = all ? groups.flatMap((g) => g.items) : (priorities?.map((p) => p.signal) ?? summary)
  const map = !!flow?.paths.length && !all
  function inspect(id: string) {
    if (!rows.some((r) => r.id === id)) showAll(true)
    expand(id)
    requestAnimationFrame(() => {
      const trigger = document.querySelector<HTMLElement>('#daily-briefing .eb-row[aria-expanded=true]')
      trigger?.focus({ preventScroll: true })
      trigger?.scrollIntoView({ block: 'nearest' })
    })
  }
  return (
    <Panel id="daily-briefing" tabIndex={-1} aria-label="Daily briefing" className="eh-panel eh-brief">
      <div className="mg-tools">
        <div className="line eh-heading">
          <h2 className="line">
            <Sparkles />
            Daily briefing
          </h2>
          <small>
            {parseDay(today).toLocaleDateString('en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
            })}
          </small>
          <div className="line end">
            {(count > summary.length || (priorities && count > priorities.length) || all) && (
              <Button
                variant="quiet"
                aria-expanded={all}
                onClick={() => {
                  showAll(!all)
                  expand(undefined)
                }}
              >
                {all ? 'Highlights' : 'Show all ' + count}
              </Button>
            )}
            {!!count && askGraph && (
              <Tooltip
                aria-label="Ask about daily briefing"
                hint="Ask about daily briefing"
                variant="quiet"
                onClick={() =>
                  askGraph(
                    'What should I act on first in my daily briefing? Trace causes and possible impacts. Cite the evidence and flag anything uncertain. Ask before making changes.',
                  )
                }
              >
                <MessageCircle />
              </Tooltip>
            )}
            <Tooltip aria-label="Refresh briefing" hint="Refresh briefing" variant="quiet" onClick={refresh}>
              <RefreshCw />
            </Tooltip>
          </div>
        </div>
        <ActionHistory learning={!example}>
          <WhatIf />
          {management && <HomeChanges items={items} briefing={briefing} today={today} open={open} />}
          {!example && sources && (
            <Button variant="quiet" aria-expanded={showSources} onClick={() => showDetails(!showSources)}>
              <Database />
              Sources
              {sources.review ? ' · Review' : sources.waiting ? ' · ' + sources.waiting + ' waiting' : ''}
            </Button>
          )}
        </ActionHistory>
      </div>
      {sources && !example && (
        <Collapse open={showSources}>
          <Sources status={sources} />
        </Collapse>
      )}
      {missing && missing.length > 0 && (
        <small role="status">
          Briefing incomplete. Could not load {missing.join(' or ')}.{' '}
          <Button variant="quiet" onClick={refresh}>
            Retry
          </Button>
        </small>
      )}
      {!count ? (
        briefing.followups || (empty && sources && showSources && !missing?.length) ? null : (
          <small role="status">
            {!missing
              ? 'Checking records and evidence…'
              : missing.length
                ? 'No items in available records.'
                : !items.length
                  ? briefing.checks?.unavailable
                    ? 'Could not check knowledge sources. Refresh the briefing to try again.'
                    : 'Add records or connect knowledge sources to start your daily briefing.'
                  : 'No active risks, recent handoffs, decision conflicts or commitments due within seven days.'}
          </small>
        )
      ) : (
        <div className={management ? 'mg-overview' : ''} data-map={map}>
          <div className="mg-main">
            {overview && (
              <div className="line mg-label">
                <h3>{all ? 'All findings' : 'Your priorities'}</h3>
                <small>
                  {[
                    overview.risks ? overview.risks + (overview.risks === 1 ? ' risk' : ' risks') : '',
                    overview.overdue ? overview.overdue + ' overdue' : '',
                    overview.projects
                      ? overview.projects + (overview.projects === 1 ? ' project' : ' projects')
                      : '',
                    overview.unassigned ? overview.unassigned + ' unassigned' : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
            )}
            <Panel className="eh-content pane">
              {rows.map((row, i) => {
                const priority = !all ? priorities?.[i] : undefined
                const Icon = icons[row.category]
                const selected = expanded === row.id
                return (
                  <motion.article {...update} key={row.id}>
                    <Button
                      className="eh-row eb-row"
                      aria-expanded={selected}
                      onClick={() => expand(selected ? undefined : row.id)}
                    >
                      {priority && (
                        <small className="mg-number" aria-hidden>
                          {String(i + 1).padStart(2, '0')}
                        </small>
                      )}
                      <span className="line eb-type">
                        <Icon />
                        {row.category === 'Decision' ? 'Decision conflict' : row.category}
                      </span>
                      <span className="clip eb-title">{row.title}</span>
                      <small className="clip eb-meta">
                        {priority?.reasons.length
                          ? [
                              priority.related.length
                                ? (row.records.find((r) => r.kind === 'project')?.title ?? row.context)
                                : row.context,
                              ...priority.reasons,
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : [row.context, row.impact && impactSummary(row.impact)]
                              .filter(Boolean)
                              .join(' · ')}
                      </small>
                      <small className="eb-date">{row.day && dayLabel(row.day, today)}</small>
                      <ChevronDown />
                    </Button>
                    <Collapse open={selected}>
                      <div className="eb-detail">
                        {row.forecast && (
                          <dl className="eb-forecast">
                            <div>
                              <dt>Finished in 14 days</dt>
                              <dd>{row.forecast.priorWeek + row.forecast.recentWeek} tasks</dd>
                            </div>
                            <div>
                              <dt>In scope</dt>
                              <dd>{row.forecast.remaining} open</dd>
                            </div>
                            <div>
                              <dt>Target</dt>
                              <dd>{row.forecast.target}</dd>
                            </div>
                            <div>
                              <dt>Projected finish</dt>
                              <dd>
                                {row.forecast.kind === 'stall'
                                  ? 'Pace stalled'
                                  : (row.forecast.projected ?? 'Over 90 days')}
                              </dd>
                            </div>
                          </dl>
                        )}
                        {row.forecast?.kind === 'delay' && row.forecast.historicalRange && (
                          <small>
                            Historical range · {row.forecast.historicalRange.earliest} to{' '}
                            {row.forecast.historicalRange.latest}. Based on errors from{' '}
                            {briefing.calibration?.accuracy?.count} earlier forecasts.
                          </small>
                        )}
                        <p>{row.detail}</p>
                        {!!priority?.related.length && (
                          <div className="mg-related">
                            <strong>Linked commitments</strong>
                            {priority.related.map((s) => (
                              <Button key={s.id} variant="quiet" onClick={() => inspect(s.id)}>
                                <span className="clip">{s.title}</span>
                                <small>{s.day && dayLabel(s.day, today)}</small>
                                <ArrowUpRight />
                              </Button>
                            ))}
                          </div>
                        )}
                        {!!row.forecast?.adjustment && (
                          <small>
                            Adjusted by {row.forecast.adjustment} days based on{' '}
                            {briefing.calibration?.samples} completed projects.
                          </small>
                        )}
                        {row.records
                          .filter(
                            (r) =>
                              !row.impact ||
                              ![...row.impact.roots, ...row.impact.affected].some((p) => p.id === r.id),
                          )
                          .map((r) => (
                            <div key={r.id}>
                              <Button variant="quiet" onClick={() => open(r)}>
                                <span className="clip">{r.title}</span>
                                <ArrowUpRight />
                              </Button>
                              {r.kind === 'decision' && r.rationale && <p>{r.rationale}</p>}
                            </div>
                          ))}
                        {row.impact && <ImpactDetails impact={row.impact} items={items} open={open} />}
                        <Evidence quotes={signalEvidence(row)} />
                        <RecoveryActions items={items} today={today} finding={row} refresh={refresh} />
                      </div>
                    </Collapse>
                  </motion.article>
                )
              })}
            </Panel>
          </div>
          {map && flow && <ImpactMap flow={flow} items={items} open={open} inspect={inspect} />}
        </div>
      )}
    </Panel>
  )
}

function Sources({ status }: { status: BriefingSources }) {
  const { apps, documents, configured, review, scheduled, waiting } = status
  return (
    <Panel className="pane eb-sources" aria-label="Knowledge sources">
      <div className="line">
        <strong>
          {review
            ? 'Review knowledge sources'
            : scheduled
              ? 'Automatic extraction'
              : configured
                ? 'Extraction paused'
                : 'Set up knowledge extraction'}
        </strong>
        {scheduled && !review && (
          <small>
            Next check ·{' '}
            {new Date(scheduled * 1000).toLocaleString('en-US', {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            })}
          </small>
        )}
        <div className="line end">
          {!!waiting && (
            <Anchor className="quiet" href="#/integrations">
              Connect apps <ArrowUpRight />
            </Anchor>
          )}
          <Anchor className="quiet" href="#/knowledge">
            Knowledge <ArrowUpRight />
          </Anchor>
        </div>
      </div>
      <dl>
        <div>
          <dt>Span documents</dt>
          <dd>{documents}</dd>
        </div>
        {apps.map((a) => (
          <div key={a.id}>
            <dt>{a.label}</dt>
            <dd>{a.status}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  )
}

function Evidence({ quotes }: { quotes: Claim[] }) {
  const [all, showAll] = useState(false)
  return (
    <>
      {(all ? quotes : quotes.slice(0, 3)).map((c) => (
        <div key={c.id} className="eb-quote">
          <p>“{c.quote}”</p>
          {c.url && (/^https:\/\//i.test(c.url) || c.url.startsWith('#/documents/')) ? (
            <Anchor href={c.url} target="_blank" rel="noreferrer">
              {apps[c.app]} · {c.title} <ArrowUpRight />
            </Anchor>
          ) : (
            <small>
              {apps[c.app]} · {c.title}
            </small>
          )}
        </div>
      ))}

      {quotes.length > 3 && (
        <Button variant="quiet" aria-expanded={all} onClick={() => showAll(!all)}>
          {all ? 'Show fewer sources' : 'Show ' + (quotes.length - 3) + ' more sources'}
        </Button>
      )}
    </>
  )
}
