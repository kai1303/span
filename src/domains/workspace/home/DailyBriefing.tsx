import { type AskGraph } from '../graphQuestion'
import { useMemo, useState } from 'react'
import { ArrowUpRight, ChevronDown, MessageCircle, RefreshCw, Plus } from 'lucide-react'
import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { motion, useMotionValue } from 'motion/react'
import { useControlMotion } from '../../../design-system/motion'
import { example } from '../repository'
import { parseDay } from '../../../design-system/dates'
import { Anchor, Button, Collapse, Panel, Tooltip } from '../../../design-system/primitives'
import type { SummaryProps } from '../../contracts'
import { dayLabel } from './Panel'
import { knowledgeNames, type Claim } from '../knowledge'
import type { BriefingModel } from './useBriefing'
import { ImpactDetails, RecoveryActions } from './ImpactDetails'
import { impactSummary, signalEvidence } from './impactAnalysis'
import { WhatIf } from './WhatIf'
import { ActionHistoryLinks } from '../ActionHistory'
import { managementOverview, exposurePaths } from './management'
import { HomeChanges } from './HomeChanges'
import { HomeGraph } from './HomeGraph'
import { priorityQueue, priorityNodeIds } from './priorityQueue'
import { ReminderRow } from './ReminderRow'
import { PriorityAdvice } from './PriorityAdvice'
import './briefing.css'
import './management.css'

const icons = {
  Risk: workspaceGlyphs.risks,
  Ownership: workspaceGlyphs.delegation,
  Decision: workspaceGlyphs.decisions,
  Commitment: workspaceGlyphs.commitments,
}
const apps = { ...knowledgeNames, documents: 'Span' }
type Props = Pick<SummaryProps, 'items' | 'today' | 'open'> & {
  management?: boolean
  create?: SummaryProps['create']
  briefing: BriefingModel
  askGraph?: AskGraph
}
export function DailyBriefing({ items, today, open, askGraph, briefing, management, create }: Props) {
  const { groups, missing, refresh } = briefing
  const preview = useMotionValue<readonly string[]>([])
  const previewProps = (ids: string[]) => ({
    onPointerEnter: (e: React.PointerEvent) => {
      if (e.pointerType !== 'touch') preview.set(ids)
    },
    onPointerLeave: () => preview.set([]),
    onFocus: (e: React.FocusEvent) => {
      if (e.currentTarget.matches(':focus-visible')) preview.set(ids)
    },
    onBlur: () => preview.set([]),
  })
  const [expanded, expand] = useState<string>()
  const [all, showAll] = useState(false)
  const { update } = useControlMotion()
  const signals = useMemo(() => groups.flatMap((g) => g.items), [groups])
  const sources = briefing.checks?.sources
  const summary = groups.flatMap((g) => g.items.slice(0, 1))
  const overview = useMemo(
    () => (management ? managementOverview(signals, today, briefing.preferences.followups) : undefined),
    [signals, today, management, briefing.preferences],
  )
  const flow = useMemo(() => overview && exposurePaths(overview.priorities), [overview])
  const queue = useMemo(
    () => overview && priorityQueue(items, today, overview.priorities),
    [items, today, overview],
  )
  const count = queue?.all.length ?? signals.length
  const rows = all ? (queue?.all ?? signals) : (queue?.top ?? summary)
  const canExpand = all || count > rows.length
  function inspect(id: string) {
    preview.set([])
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
            <TwoToneIcon {...workspaceGlyphs.briefing} />
            {management ? (all ? 'All priorities' : 'Your priorities') : 'Daily briefing'}
          </h2>
          <small>
            {parseDay(today).toLocaleDateString('en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
            })}
          </small>
          <div className="line end">
            {canExpand && (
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
        <ActionHistoryLinks>
          <WhatIf />
          {management && <HomeChanges items={items} briefing={briefing} today={today} open={open} />}
        </ActionHistoryLinks>
      </div>
      {!example && sources && (sources.review || sources.waiting > 0) && (
        <small role="status">
          {sources.review ? (
            <Anchor className="quiet" href="#/knowledge?view=review">
              Review knowledge sources <ArrowUpRight />
            </Anchor>
          ) : (
            <Anchor className="quiet" href="#/integrations">
              Connect {sources.waiting} {sources.waiting === 1 ? 'source' : 'sources'} <ArrowUpRight />
            </Anchor>
          )}
        </small>
      )}
      {missing && missing.length > 0 && (
        <small role="status">
          Briefing incomplete. Could not load {missing.join(' or ')}.{' '}
          <Button variant="quiet" onClick={refresh}>
            Retry
          </Button>
        </small>
      )}
      <div className={management ? 'mg-overview' : ''} data-map={!!queue}>
        <div className="mg-main">
          {!count ? (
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
          ) : (
            <>
              {overview && queue && (
                <div className="line mg-label">
                  <small>
                    {[
                      overview.risks ? overview.risks + (overview.risks === 1 ? ' risk' : ' risks') : '',
                      queue.overdue ? queue.overdue + ' overdue' : '',
                      overview.projects
                        ? overview.projects + (overview.projects === 1 ? ' project' : ' projects')
                        : '',
                      overview.unassigned ? overview.unassigned + ' unassigned' : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                  {create && (
                    <Tooltip
                      variant="quiet"
                      className="end"
                      hint="New task"
                      aria-label="New task"
                      onClick={() => create('issue', { target: today })}
                    >
                      <Plus />
                    </Tooltip>
                  )}
                </div>
              )}
              <Panel className="eh-content pane">
                {rows.map((row, i) => {
                  const highlight = management ? previewProps(priorityNodeIds(row)) : undefined
                  const selected = expanded === row.id
                  const toggle = () => expand(selected ? undefined : row.id)
                  const matches = queue?.advice.get(row.id)
                  if ('reminder' in row)
                    return (
                      <ReminderRow
                        key={row.id}
                        {...{ row, today, open, highlight, selected, toggle }}
                        advice={matches && create && <PriorityAdvice advice={matches} create={create} />}
                        index={i}
                      />
                    )
                  const priority = overview?.priorities.find((p) => p.signal === row)
                  const recovery = (
                    <RecoveryActions
                      items={items}
                      today={today}
                      finding={row}
                      refresh={refresh}
                      advice={matches}
                      create={create}
                    />
                  )
                  return (
                    <motion.article {...update} key={row.id}>
                      <Button
                        className="eh-row eb-row"
                        {...highlight}
                        aria-expanded={selected}
                        onClick={toggle}
                      >
                        {management && (
                          <small className="mg-number" aria-hidden>
                            {String(i + 1).padStart(2, '0')}
                          </small>
                        )}
                        <span className="line eb-type">
                          <TwoToneIcon {...icons[row.category]} size={15} />
                          {row.category === 'Decision' ? 'Decision conflict' : row.category}
                        </span>
                        <span className="clip eb-title">{row.title}</span>
                        <small className="clip eb-meta">
                          {priority?.reasons.length
                            ? [
                                priority?.related.length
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
                          {matches && recovery}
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
                          {row.impact && (
                            <ImpactDetails
                              impact={row.impact}
                              items={items}
                              open={open}
                              management={
                                queue && {
                                  today,
                                  related: priority?.related,
                                  tasks: queue.linked.get(row.id),
                                  inspect,
                                  previewProps,
                                }
                              }
                            />
                          )}
                          <Evidence quotes={signalEvidence(row)} />
                          {!matches && recovery}
                        </div>
                      </Collapse>
                    </motion.article>
                  )
                })}
              </Panel>
            </>
          )}
        </div>
        {queue && flow && (
          <HomeGraph
            {...{ flow, items, open, inspect, preview, askGraph }}
            claims={briefing.claims}
            alerts={queue.alerts}
          />
        )}
      </div>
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
