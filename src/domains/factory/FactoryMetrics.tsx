import { ModelRecommendations } from './RoutingRecommendations'
import { RoutingApprovalPanel } from './RoutingApprovalPanel'
import type { RoutingRule } from './routingApproval'
import { sessionAction } from './SessionAction'
import { ProfileComparison } from './ProfileComparison'
import { labels as profiles, describeProfile } from './factoryProfiles'
import { filterProfiles, profileKey, type ProfileFilter } from './profileMetrics'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useAnimate, useReducedMotion } from 'motion/react'
import { ChevronRight, RefreshCw, X } from 'lucide-react'
import { Button, Notice, Select, Switcher, Tooltip } from '../../design-system'
import { MetricPanel } from './MetricPanel'
import { endpoint, example } from '../workspace/repository'
import { AgentUtilization, PrCost } from './EfficiencyCharts'
import { stageSessions, type StageScope } from './efficiency'
import { labels, stages, type Board, type Run } from './model'
import { compact, duration, mode, period, roles, type SessionMetric } from './metrics'
import {
  metricBar,
  MetricRow,
  Activity,
  Comparison,
  Productivity,
  Quality,
  StageEfficiency,
  type Group,
} from './MetricCharts'
import { Insights, TimeBreakdown, TokenCosts, VerificationWork } from './MetricDetails'
import { ModelCharts } from './ModelCharts'
import { ModelTrafficFlow } from './ModelTrafficFlow'
import { focusedValues, type Focus } from './metricAnalysis'

import { exampleMetrics, exampleRollout } from './metricsExample'
import { FactoryUsageCharts, SessionTrend } from './FactoryUsageCharts'
import { SessionCharts } from './SessionCharts'
import { SessionFunnel, StageRanking, Reliability } from './FactoryOperations'
import { StageDurations } from './StageDurations'
import { ModelRouting, StageTokens } from './FactoryDistributions'
import { FactoryStageFlow } from './FactoryStageFlow'
import './metrics.css'

import { sections, type Section } from './headlineTrends'
import { Headlines } from './MetricHeadlines'
type Props = { board: Board; now: number; initialDays: 7 | 30 | 90; onOpen: (run: Run) => void }
function Sessions({
  rows,
  board,
  onOpen,
  group,
  title,
  clear,
}: Pick<Props, 'board' | 'onOpen'> & {
  rows: SessionMetric[]
  group?: Group
  title?: string
  clear?: () => void
}) {
  const [all, expand] = useState(false)
  const retained = new Map(board.runs.map((run) => [run.id, run]))
  const byId = new Map(rows.map((r) => [r.id, r]))
  const selected = group ? group.ids.flatMap((id) => byId.get(id) ?? []) : rows
  const available = selected.filter((r) => retained.has(r.id))
  const visible = group ? selected : available
  const multiRepo = new Set(visible.map((row) => row.repository)).size > 1
  const points = visible.map((r) => focusedValues(r, group?.focus))
  const maxMs = Math.max(...points.map((v) => v.ms ?? 0)),
    maxTokens = Math.max(...points.map((v) => v.tokens.value ?? 0))
  return (
    <MetricPanel aria-label="Matching sessions">
      <div className="line sf-wrap">
        <h2>
          {group?.label ?? title ?? 'Recent sessions'} · {selected.length}
        </h2>
        {group && (
          <Button variant="quiet" onClick={clear}>
            <X /> Close sessions
          </Button>
        )}
      </div>
      {group?.focus?.role && <small>Time and tokens for {group.focus.role} only</small>}
      {group?.focus?.part && <small>Selected time and total session tokens</small>}
      {group?.focus?.repair && <small>Total work time and tokens spent repeating stages</small>}
      <div>
        {visible.length > 0 && (
          <div className="fm-session fm-head">
            <span>Conversation</span>
            <span>Time</span>
            <span>Tokens</span>
            <span>Status</span>
          </div>
        )}
        {visible.slice(0, all ? undefined : 5).map((row, i) => {
          const run = retained.get(row.id)
          const { ms, tokens } = points[i]
          const body = (
            <>
              <span>
                <strong className="clip">{run?.title ?? row.label}</strong>
                <small
                  title={
                    row.factoryProfile &&
                    describeProfile(row.factoryProfile, row.stageModels ?? run?.profiles)
                  }
                >
                  {[
                    run ? (multiRepo ? row.label : null) : 'Archived',
                    new Date(row.created).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
                    profiles[profileKey(row)] + (row.factoryProfile ? ' · ' + row.factoryProfile.source : ''),
                    mode(row) === 'Unknown' ? null : mode(row),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              {metricBar('Time', ms, maxMs, '#6dd9e1', false, duration(ms))}
              {metricBar(
                'Tokens',
                tokens.value,
                maxTokens,
                '#aba3f9',
                !!tokens.missing,
                compact(tokens.value),
              )}
              <span>{row.pr ? 'PR #' + row.pr : labels[row.stage]}</span>
            </>
          )
          return run ? (
            <Button variant="quiet" className="fm-session" key={row.id} onClick={() => onOpen(run)}>
              {body}
              <ChevronRight />
            </Button>
          ) : (
            <div key={row.id} className="fm-session fm-archive">
              {body}
            </div>
          )
        })}
      </div>
      {visible.length > 5 && (
        <Button variant="quiet" onClick={() => expand(!all)}>
          {all ? 'Show less' : 'View all sessions'}
        </Button>
      )}
      {selected.length > available.length && (
        <small>Archived conversations are available as metrics only.</small>
      )}
      {!selected.length && <small>No matching sessions.</small>}
    </MetricPanel>
  )
}

export function FactoryMetrics({ board, now, initialDays, onOpen }: Props) {
  const [demo, setDemo] = useState<RoutingRule[]>(example ? [exampleRollout] : [])
  const [section, change] = useState<Section>('Overview')
  const [rate, setRate] = useState('')
  const [scope, setScope] = useState<StageScope>('all')
  const role = scope === 'all' ? undefined : scope
  const modelStage = role ? stages[roles.indexOf(role)].name : 'Coding'
  function chooseStage(value: StageScope) {
    setScope(value)
    setFlowId('all')
    filter(undefined)
  }
  const [days, range] = useState(initialDays)
  const [flowId, setFlowId] = useState('all')
  const [repo, choose] = useState('all')
  const [group, filter] = useState<Group>()
  const details = useRef<HTMLDivElement>(null)
  const origin = useRef<{ button: HTMLElement; top: number } | null>(null)
  const page = useRef<HTMLDivElement>(null)
  const returning = useRef(false)
  useLayoutEffect(() => {
    if (group) {
      details.current?.focus({ preventScroll: true })
      details.current?.scrollIntoView({ block: 'start' })
    } else if (returning.current) {
      const previous = origin.current
      returning.current = false
      origin.current = null
      if (!previous?.button.isConnected || !page.current) return
      previous.button.focus({ preventScroll: true })
      page.current.scrollTop = previous.top
    }
  }, [group])
  function closeSessions() {
    returning.current = true
    filter(undefined)
  }
  const [sessions, load] = useState<SessionMetric[]>()
  const [metricsVersion, setMetricsVersion] = useState<number>()
  const [error, report] = useState(false)
  const [refresh, retry] = useState(0)
  const active = board.runs.some((r) =>
    ['coding', 'planning', 'checking', 'preparing', 'approving', 'verifying'].includes(r.stage),
  )
  useEffect(() => {
    if (example) return
    const controller = new AbortController()
    async function read() {
      try {
        const response = await fetch(endpoint + '/factory/metrics', {
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!response.ok) throw Error()
        const data = await response.json()
        if (!Array.isArray(data.sessions)) throw Error()
        if (!controller.signal.aborted) {
          load(data.sessions)
          setMetricsVersion(data.version)
          report(false)
        }
      } catch {
        if (!controller.signal.aborted) report(true)
      }
    }
    void read()
    const poll = active ? window.setInterval(read, 10000) : undefined
    window.addEventListener('focus', read)
    return () => {
      controller.abort()
      window.clearInterval(poll)
      window.removeEventListener('focus', read)
    }
  }, [board.version, refresh, active])
  const [profile, pickProfile] = useState<ProfileFilter>('all')
  const [content, animate] = useAnimate<HTMLDivElement>()
  const reduced = useReducedMotion()
  useLayoutEffect(() => {
    if (reduced || !content.current) return
    const fade = animate(content.current, { opacity: [0.72, 1] }, { duration: 0.2, ease: 'easeOut' })
    return () => fade.complete()
  }, [days, repo, profile, scope, reduced, content, animate])
  const allRows = example ? exampleMetrics(now, board.runs) : sessions
  const data = allRows && stageSessions(filterProfiles(allRows, profile), scope)
  const repos = new Map(allRows?.map((r) => [r.repository, r.label]))
  const routing = {
    board,
    demo,
    setDemo,
    repos,
    stale: error || (!example && metricsVersion !== board.version),
  }
  const rows = period(data ?? [], now, days, repo)
  const prior = period(data ?? [], now, days, repo, true)
  function select(label: string, selected: SessionMetric[], focus?: Focus) {
    if (label && document.activeElement instanceof HTMLElement && page.current) {
      origin.current = { button: document.activeElement, top: page.current.scrollTop }
    }
    filter(label ? { label, focus, ids: selected.map((r) => r.id) } : undefined)
  }
  const props = { rows, select }
  const flowProps = { ...props, board, flowId, setFlowId }
  const repaired = rows.filter((r) => r.repairs.length)
  const fixes = rows.flatMap((r) => r.repairs)
  const trends = section === 'Overview' && data && data.length > 0 && (
    <FactoryUsageCharts rows={data} {...{ now, days, repo, select }} />
  )
  const matching = group && data && (
    <div
      ref={details}
      tabIndex={-1}
      aria-live="polite"
      onKeyDown={(e) => {
        if (e.key === 'Escape') closeSessions()
      }}
    >
      <Sessions
        key={group.label}
        board={board}
        rows={data}
        onOpen={onOpen}
        group={group}
        clear={closeSessions}
      />
    </div>
  )
  return (
    <div ref={page} className="kg-main fm-page">
      <div className="sf fm-body">
        <Switcher
          label="Metrics section"
          options={sections}
          value={section}
          fit
          onChange={(s) => {
            change(s)
            filter(undefined)
          }}
        />
        <div className="fm-filters" role="group" aria-label="Metrics filters">
          <div className="line fm-scope">
            <Select
              label="Repository"
              value={repo}
              options={[
                { value: 'all', label: 'All repositories' },
                ...Array.from(repos, ([value, label]) => ({ value, label })),
              ]}
              onChange={(v) => {
                setFlowId('all')
                choose(v)
                filter(undefined)
              }}
            />
            <Select
              label="Metrics profile"
              value={profile}
              options={[
                { value: 'all', label: 'All profiles' },
                ...Object.entries(profiles).map(([value, label]) => ({
                  value: value as ProfileFilter,
                  label,
                })),
              ]}
              onChange={(value) => {
                pickProfile(value as ProfileFilter)
                setFlowId('all')
                filter(undefined)
              }}
            />
            <Select
              label="Metrics stage"
              value={scope}
              options={[
                { label: 'All stages', value: 'all' as const },
                ...stages.map((s, i) => ({ label: s.name, value: roles[i] })),
              ]}
              onChange={chooseStage}
            />
          </div>
          <div className="line fm-period">
            <Switcher
              label="Metrics period"
              fit
              options={[7, 30, 90] as const}
              value={days}
              optionLabel={(v) => v + 'D'}
              onChange={(d) => {
                setFlowId('all')
                range(d)
                filter(undefined)
              }}
            />
            {!example && (
              <Tooltip
                variant="quiet"
                hint="Refresh metrics"
                aria-label="Refresh metrics"
                onClick={() => retry(refresh + 1)}
              >
                <RefreshCw />
              </Tooltip>
            )}
          </div>
        </div>
        {role && (
          <small role="status">
            Sessions that reached {modelStage} · Stage duration and model charts show {modelStage} only. Other
            charts include the full session.
          </small>
        )}
        {error && (
          <Notice role="alert">
            Couldn’t refresh metrics. {data && 'Showing the last available results.'}
          </Notice>
        )}
        {section === 'Models' && !rows.length && <RoutingApprovalPanel {...routing} items={[]} share={25} />}
        {!data ? (
          !error && <p role="status">Loading metrics…</p>
        ) : !rows.length ? (
          <>
            <MetricPanel>
              <h2>No sessions started in this period</h2>
              <p>Try another stage, profile, repository or time period.</p>
            </MetricPanel>
            {matching}
            {trends}
          </>
        ) : (
          <div ref={content} key={section} className="fm-content">
            <Headlines
              now={now}
              days={days}
              section={section}
              repo={repo}
              profile={profile}
              prior={prior}
              {...props}
            />
            <div className="fm-plots">
              {matching}
              {section === 'Overview' && (
                <>
                  <ProfileComparison {...props} />
                  {trends}
                  <Activity {...props} days={days} now={now} />
                  <SessionCharts {...props} days={days} now={now} />
                  <SessionFunnel {...props} />
                  <Insights {...props} prior={prior} />
                  <StageEfficiency {...props} />
                  <Quality {...props} />
                </>
              )}
              {section === 'Bottlenecks' && (
                <>
                  <FactoryStageFlow {...flowProps} />
                  <SessionTrend kind="wait" {...props} {...{ prior, days, now }} />
                  <StageRanking scope={scope} chooseStage={chooseStage} {...props} days={days} now={now} />
                  <StageDurations
                    role={scope}
                    key={JSON.stringify([repo, profile])}
                    {...props}
                    days={days}
                    now={now}
                  />
                  <TimeBreakdown {...props} />
                  <AgentUtilization {...props} />
                  <VerificationWork {...props} />
                  <Productivity {...props} />
                </>
              )}
              {section === 'Token efficiency' && (
                <>
                  <SessionTrend kind="cache" {...props} {...{ prior, days, now }} />
                  <StageTokens {...props} />
                  <PrCost
                    rate={rate}
                    setRate={setRate}
                    key={days + repo + profile + scope}
                    {...props}
                    days={days}
                    now={now}
                  />
                  <Activity {...props} days={days} now={now} tokens />
                  <StageEfficiency {...props} />
                  <TokenCosts {...props} />
                </>
              )}
              {section === 'Models' && (
                <>
                  <ModelRecommendations
                    routing={routing}
                    key={JSON.stringify([days, repo, profile, scope])}
                    {...props}
                    role={role}
                  />
                  <ModelCharts
                    {...props}
                    {...{ prior, now, days }}
                    stage={modelStage}
                    setStage={(name) => chooseStage(roles[stages.findIndex((s) => s.name === name)])}
                  />
                  <ModelTrafficFlow key={scope} role={role} {...props} days={days} />
                  <ModelRouting key={scope + '-routing'} role={role} {...props} />
                  <Comparison {...props} />
                </>
              )}
              {section === 'Quality' && (
                <>
                  <FactoryStageFlow {...flowProps} quality />
                  <SessionTrend kind="quality" {...props} {...{ prior, days, now }} />
                  <Reliability {...props} days={days} now={now} />
                  <Quality {...props} />
                  <MetricPanel heading="Repair sources">
                    {(['checking', 'verifying'] as const).map((stage) => {
                      const name = stage === 'checking' ? 'Testing' : 'Review'
                      const count = fixes.filter((s) => s === stage).length
                      return (
                        <MetricRow
                          key={stage}
                          className="fm-time"
                          variant="quiet"
                          disabled={!count}
                          selection={() =>
                            sessionAction(
                              select,
                              name + ' repairs',
                              repaired.filter((r) => r.repairs.includes(stage)),
                            )
                          }
                        >
                          {name}
                          {metricBar(name + ' repairs', fixes.length ? count : null, fixes.length, '#dfaa68')}
                        </MetricRow>
                      )
                    })}
                    <small>
                      First pass means the checked patch reached human review without an automatic repair.
                    </small>
                  </MetricPanel>
                </>
              )}
              {!group && (
                <Sessions
                  board={board}
                  rows={section === 'Quality' ? repaired : rows}
                  onOpen={onOpen}
                  title={section === 'Quality' ? 'Sessions requiring repairs' : undefined}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
