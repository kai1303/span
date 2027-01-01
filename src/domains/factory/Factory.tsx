import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChartColumn,
  Settings2,
  SlidersHorizontal,
  GitPullRequest,
  Pause,
  Play,
  Plus,
  RefreshCw,
} from 'lucide-react'
import {
  Anchor,
  Button,
  LayoutIcon,
  Modal,
  Notice,
  Panel,
  Popover,
  SearchField,
  ViewTabs,
  Tooltip,
  Select,
  SpanLoading,
  useControlMotion,
} from '../../design-system'
import type { ExtensionProps } from '../../shell/extensions'
import { example } from '../workspace/repository'
import { isContributor } from '../workspace/identity'
import { date, runStatus, sessionTrace, shortName, stages, ticketLabel } from './model'
import { useFactoryScope } from './FactoryScope'
import { AgentIntake } from './AgentIntake'
import { AgentSettings } from './AgentSettings'
import { RunBadge } from './RunDetail'
import { filterFlow } from './useSessionFlow'
import { FactoryTeamControl } from './FactoryTeam'
import { factoryActivity, factoryTeam } from './team'
import { FactoryMetrics } from './FactoryMetrics'
import { SessionFlow } from './SessionFlow'
import { RunExplorer } from './RunExplorer'
import '../workspace/knowledge-page.css'
import './factory.css'

const views = ['Graph', 'Explorer', 'Metrics'] as const
const periods = [
  { value: 'all', label: 'All sessions' },
  { value: '1', label: 'Last 24 hours' },
  { value: '7', label: 'Last 7 days' },
]
export default function Factory({ now, query }: ExtensionProps) {
  const scope = useFactoryScope()
  const { reduced } = useControlMotion()
  const viewParam = new URLSearchParams(query).get('view')
  const view = views.find((v) => v.toLowerCase() === viewParam) ?? 'Graph'
  function setView(value: (typeof views)[number]) {
    location.hash = value === 'Graph' ? '/factory' : '/factory?view=' + value.toLowerCase()
  }
  const [launch, showLaunch] = useState(false)
  const [teamVisible, showTeam] = useState(true)
  const [settings, showSettings] = useState(false)
  const [search, setSearch] = useState('')
  const [stage, setStage] = useState('')
  const [period, setPeriod] = useState('all')
  const opened = useRef<string | undefined>(undefined)
  const runs = scope?.board?.runs ?? []
  const since = period === 'all' || example ? 0 : now - Number(period) * 86400000
  const flow = scope && filterFlow(scope.flow, search, stage, since)
  const visits = flow?.visits
  const graph = view === 'Graph'
  const agents = useMemo(
    () => (graph ? factoryActivity(visits ?? [], stage) : factoryTeam(visits ?? [], stage)),
    [graph, visits, stage],
  )
  // Wait for the graph to mount before starting the example handoffs.
  const setMounted = flow?.setMounted
  useEffect(() => {
    if (!example || !setMounted) return
    setMounted(true)
    return () => setMounted(false)
  }, [setMounted])
  const params = new URLSearchParams(query)
  const metricPeriod = params.get('days')
  const selected = params.get('run')
  const history = !selected && params.get('history') === 'sessions'
  const run = runs.find((r) => r.id === selected && r.stage !== 'discarded')
  // Resolve a saved link once. Board refreshes must not reset the conversation or selected document.
  useEffect(() => {
    if (!selected) {
      opened.current = undefined
      return
    }
    if (!scope || !run || opened.current === query) return
    opened.current = query
    const target = new URLSearchParams(query)
    const view = target.get('view')
    const spec = view === 'spec' && !!run.specKit?.revisions.length
    const role = view === 'checks' || view === 'plan' ? 'Testing' : view === 'review' ? 'Review' : undefined
    const visit =
      role &&
      sessionTrace([run]).visits.find(
        (v) => v.stage.name === role && v.attempt === (view === 'plan' ? 0 : (run.repairs?.length ?? 0)),
      )
    if (view === 'knowledge') {
      const { visits } = sessionTrace([run])
      const reported = visits.find(
        (v) =>
          v.stage.name.toLowerCase() === target.get('stage') && String(v.attempt) === target.get('attempt'),
      )
      scope.resume(run, 'open', (reported ?? visits.find((v) => v.current))?.id, 'Knowledge')
    } else if (run.stage === 'specReview') scope.resume(run, 'open', run.id + ':0', spec ? 'Spec' : undefined)
    else if (visit)
      scope.resume(
        run,
        'open',
        visit.id,
        view === 'checks' ? 'Checks' : view === 'review' ? undefined : 'Activity',
      )
    else if (view === 'activity') scope.resume(run, 'open', undefined, 'Activity')
    else
      scope.resume(
        run,
        'open',
        spec ? run.id + ':0' : undefined,
        spec ? 'Spec' : run.patch ? 'Changes' : 'Activity',
      )
  }, [query, selected, run, scope])
  if (!scope || !flow) return null
  const { paused, pause, stopped } = flow
  const sessions = Array.from(
    new Map(
      flow.visits
        .filter((v) => v.current && (!stage || v.stage.name === stage))
        .reverse()
        .map((v) => [v.run.id, v]),
    ).values(),
  )
  const filters = [stage, period !== 'all' && periods.find((p) => p.value === period)?.label]
    .filter(Boolean)
    .join(' · ')
  const filtered = !!(search.trim() || filters)
  function showAll() {
    setSearch('')
    setStage('')
    setPeriod('all')
  }

  const { board, error, request, busy, runLimit, queue } = scope
  // Keep the same content area as the route fallback until the board is ready.
  if (!board && !error) return <SpanLoading label="Loading factory" />
  const close = () => {
    location.hash = '/factory'
  }
  function openSession(id: string, section?: 'Changes') {
    const visit = flow?.visits.find((v) => v.id === id)
    if (!visit) return
    if (selected) close()
    setView('Graph')
    flow?.open(id)
    scope?.resume(visit.run, 'open', id, section)
  }
  const team = { agents, graph, filtered, paused: stopped, open: openSession }
  const inlineTeam = graph && agents.length > 0
  return (
    <div className="kg-page sf-canvas">
      <ViewTabs
        label="Factory view"
        tabs={views.map((key) => ({ key, label: key }))}
        value={view}
        icon={(name) => (name === 'Metrics' ? <ChartColumn size={16} /> : <LayoutIcon name={name} />)}
        onChange={setView}
      >
        <Button variant="pill" className="end" onClick={() => scope.newChat.current?.()}>
          <Plus /> New task
        </Button>
      </ViewTabs>
      {view !== 'Metrics' && (
        <div className="kg-tools line">
          <div className="kg-search">
            <SearchField
              label="Search sessions"
              value={search}
              maxLength={512}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && sessions.length) openSession(sessions[0].id)
              }}
            />
            <Popover
              label="Search filters"
              title={filters || 'Search filters'}
              valueLabel={filters}
              align="end"
              className={'quiet kg-filter' + (filters ? ' active' : '')}
              surface="ds-panel kg-search-filters"
              trigger={<SlidersHorizontal />}
            >
              {() => (
                <>
                  <div className="ds-panel-row">
                    Stage
                    <Select
                      label="Current stage"
                      value={stage || 'all'}
                      options={[
                        { value: 'all', label: 'All stages' },
                        ...stages.map(({ name, color }) => ({
                          value: name,
                          label: name,
                          icon: <i className="kg-domain-dot" aria-hidden style={{ background: color }} />,
                        })),
                      ]}
                      onChange={(value) => setStage(value === 'all' ? '' : value)}
                    />
                  </div>
                  {!example && (
                    <div className="ds-panel-row">
                      Period
                      <Select
                        label="Session period"
                        value={period}
                        onChange={(value) => setPeriod(value)}
                        options={periods}
                      />
                    </div>
                  )}
                </>
              )}
            </Popover>
          </div>
          <div className="line sf-actions">
            <FactoryTeamControl
              {...team}
              expanded={inlineTeam ? teamVisible : undefined}
              toggle={() => showTeam(!teamVisible)}
            />
            {example ? (
              <>
                {!reduced && (
                  <Button variant="quiet" onClick={() => pause(!paused)}>
                    {paused ? <Play /> : <Pause />} {paused ? 'Play' : 'Pause'}
                  </Button>
                )}
                <Anchor
                  className="pill sf-personal"
                  href={'/?role=' + (isContributor ? 'ic' : 'em') + '#/factory'}
                >
                  Open personal workspace
                </Anchor>
              </>
            ) : (
              <>
                <Tooltip
                  variant="quiet"
                  hint="Run existing task"
                  aria-label="Run existing task"
                  aria-haspopup="dialog"
                  disabled={!board || busy}
                  onClick={() => showLaunch(true)}
                >
                  <Play />
                </Tooltip>
                <Tooltip
                  variant="quiet"
                  hint="Agent settings"
                  aria-label="Agent settings"
                  disabled={!board}
                  onClick={() => showSettings(true)}
                >
                  <Settings2 />
                </Tooltip>
                <Tooltip
                  hint="Refresh"
                  variant="quiet"
                  aria-label="Refresh"
                  disabled={busy}
                  onClick={() => void request()}
                >
                  <RefreshCw />
                </Tooltip>
              </>
            )}
          </div>
        </div>
      )}
      {view !== 'Metrics' && board && !example && (scope.live.length > 0 || queue.length > 0) && (
        <div className="line sf-capacity" role="group" aria-label="Active runs">
          <small role="status">
            {scope.live.length}/{runLimit} running{scope.full && ' · Full'}
            {' · '}
            {queue.length} waiting
          </small>
          {scope.live.map((row) => (
            <Tooltip
              key={row.id}
              variant="quiet"
              aria-pressed={scope.session?.run.id === row.id}
              hint={ticketLabel(row.task) + ' · ' + row.title}
              onClick={() => {
                if (selected) close()
                scope.resume(row)
              }}
            >
              <span className="clip">{row.title}</span>
              <small>{runStatus(row)}</small>
            </Tooltip>
          ))}
          {queue.length > 0 && (
            <ol className="sf-queue" aria-label="Waiting runs">
              {queue.map((row, index) => (
                <li key={row.id} className="line">
                  <small>{index + 1}.</small>
                  <span>{row.title}</span>
                  <Button
                    variant="quiet"
                    aria-label={'Cancel waiting task ' + row.title}
                    disabled={busy}
                    onClick={() => void request('/queue/' + row.id, {}, 'DELETE')}
                  >
                    Cancel
                  </Button>
                </li>
              ))}
            </ol>
          )}
          {!!queue.length && !scope.full && <small>Review or discard a run to free history space.</small>}
        </div>
      )}
      {board && launch && !example && (
        <Modal title="Run existing task" size="compact" busy={busy} onClose={() => showLaunch(false)}>
          <AgentIntake
            onStarted={(started) => {
              showLaunch(false)
              if (!started) return
              if (selected) close()
              showAll()
              scope.resume(started)
            }}
          />
        </Modal>
      )}
      {error && <Notice role="alert">{error}</Notice>}
      {board &&
        (view === 'Metrics' ? (
          <FactoryMetrics
            initialDays={metricPeriod === '90' ? 90 : metricPeriod === '7' ? 7 : 30}
            board={board}
            now={now}
            onOpen={(run) => scope.resume(run, 'open', undefined, 'Activity')}
          />
        ) : view === 'Explorer' && sessions.length ? (
          <RunExplorer
            sessions={sessions}
            visits={flow.visits}
            paused={stopped}
            opened={scope.session?.visitId}
            open={openSession}
          />
        ) : (
          <SessionFlow
            team={inlineTeam && teamVisible ? team : undefined}
            showAll={filtered ? showAll : undefined}
            flowData={flow}
            openSession={openSession}
            now={now}
            paused={stopped}
          />
        ))}
      {board && settings && <AgentSettings close={() => showSettings(false)} />}
      {board && history && (
        <Modal title="Session history" onClose={close}>
          {!runs.length && <small>No sessions yet.</small>}
          <Panel className="sf-history" aria-label="Recent runs">
            {board.runs.map((r) => (
              <Anchor key={r.id} className="sf-run" href={'#/factory?run=' + r.id}>
                <div className="line">
                  <GitPullRequest />
                  <strong className="clip">{r.title}</strong>
                </div>
                <small>
                  {shortName(r.path)} · {date(r.created)}
                </small>
                <RunBadge run={r} />
              </Anchor>
            ))}
          </Panel>
        </Modal>
      )}
      {board && selected && !run && <small role="status">This session is no longer available.</small>}
    </div>
  )
}
