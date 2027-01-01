import { sessionAction } from './SessionAction'
import { Button, Select } from '../../design-system'
import { MetricPanel } from './MetricPanel'
import { labels, stages, type Board, type Run } from './model'
import { duration, roles, type SessionMetric } from './metrics'
import { metricBar, MetricRow } from './MetricCharts'
import { testingEvidence } from './checkSummary'
import { deliverySignals, stageFlow, sessionClock } from './stageFlow'
import './stageFlow.css'

type Props = {
  board: Board
  rows: SessionMetric[]
  flowId: string
  setFlowId: (id: string) => void
  select: (name: string, rows: SessionMetric[]) => void
  quality?: boolean
}

export function FactoryStageFlow({ board, rows, flowId, setFlowId, select, quality }: Props) {
  const runs = new Map(board.runs.map((r) => [r.id, r]))
  const titles = new Set<string>()
  const duplicates = new Set<string>()
  for (const run of board.runs) {
    if (titles.has(run.title)) duplicates.add(run.title)
    titles.add(run.title)
  }
  function sessionName(row: SessionMetric) {
    const run = runs.get(row.id)
    if (!run) return new Date(row.created).toLocaleString() + ' · ' + row.label
    const ticket = /^ST-\d+$/.test(run.task) ? run.task + ' · ' : ''
    const prefix = duplicates.has(run.title)
      ? new Date(row.created).toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
          second: '2-digit',
        }) + ' · '
      : ''
    return ticket + prefix + run.title
  }
  const selected = rows.find((r) => r.id === flowId)
  const scope = selected ? [selected] : rows
  const title = quality ? 'Delivery quality' : 'Stage time and turns'
  return (
    <MetricPanel
      className="fm-flow"
      aria-label={title}
      heading={
        <div className="line fm-controls">
          <h2>{title}</h2>
          <Select
            label="Session for this chart"
            value={selected?.id ?? 'all'}
            options={[
              { value: 'all', label: 'All sessions · ' + rows.length },
              ...rows.map((r) => ({
                value: r.id,
                label: sessionName(r),
              })),
            ]}
            onChange={setFlowId}
          />
        </div>
      }
    >
      {quality ? (
        <Outcomes
          key={flowId}
          run={scope.length === 1 ? runs.get(scope[0].id) : undefined}
          rows={scope}
          select={select}
        />
      ) : (
        <Breakdown key={flowId} rows={scope} select={select} />
      )}
    </MetricPanel>
  )
}

type ChartProps = Pick<Props, 'rows' | 'select'>
function precise(ms: number) {
  const sec = Math.round(ms / 1000)
  return sec < 3600 ? duration(ms) : Math.floor(sec / 60) + 'm ' + (sec % 60) + 's'
}
function Breakdown({ rows, select }: ChartProps) {
  const flow = stageFlow(rows)
  const clock = rows.length === 1 ? sessionClock(rows[0]) : undefined
  const totalTurns = flow.stages.reduce((n, s) => n + s.turns, 0)
  const max = Math.max(...flow.stages.map((s) => s.ms))
  const missing = flow.stages.reduce((n, s) => n + s.unattributed, 0)
  const auto = flow.stages.reduce((n, s) => n + s.automatic, 0)
  return (
    <>
      {clock && (
        <div className="fm-flow-summary">
          <span>
            <strong>{precise(clock.elapsed)}</strong> elapsed
          </span>
          <span>
            <strong>{precise(clock.active)}</strong> active
          </span>
          <span>
            <strong>{precise(clock.outside)}</strong> outside visits
          </span>
          <span>
            <strong>{totalTurns || '—'}</strong> linked turns
          </span>
        </div>
      )}
      <div className="fm-work-grid">
        <small>Stage</small>
        <small>Work time</small>
        <small>Visits</small>
        <small>Codex turns</small>
        {flow.stages.map((s, i) => (
          <div className="fm-work-row" key={s.role}>
            <span>{stages[i].name}</span>
            {s.measured ? (
              metricBar(
                stages[i].name + ' work time',
                s.ms,
                max,
                stages[i].color,
                s.measured < s.visits,
                duration(s.ms),
              )
            ) : (
              <small>—</small>
            )}
            <span>{s.visits || '—'}</span>
            <span>
              {s.turns || (!s.visits || s.unattributed ? '—' : 0)}
              {s.unattributed > 0 && s.turns > 0 ? '*' : ''}
            </span>
          </div>
        ))}
      </div>
      <small>
        Visits include discussions and {auto} automated {auto === 1 ? 'check' : 'checks'}. One visit can
        contain several Codex turns.
        {missing > 0 &&
          ' * Only linked turns are counted. ' +
            missing +
            ' ' +
            (missing === 1 ? 'visit has' : 'visits have') +
            ' no turn record.'}
      </small>
      <div className="fm-flow-summary">
        <span>
          <strong>{flow.handoffs}</strong> handoffs
        </span>
        <span>
          <strong>{flow.returns}</strong> back to earlier stages
        </span>
        <span>
          <strong>{flow.repeats}</strong> same-stage repeats
        </span>
      </div>
      {flow.edges.length > 0 ? (
        <div>
          <div className="fm-route">
            <small>Transition</small>
            <small>Count</small>
            <small>Total gap</small>
            <small>Reason</small>
          </div>
          {flow.edges.map((edge) => {
            const from = stages[roles.indexOf(edge.from)].name,
              to = stages[roles.indexOf(edge.to)].name
            const label = from === to ? from + ' repeat' : from + ' → ' + to
            return (
              <MetricRow
                key={label}
                className="fm-route"
                variant="quiet"
                selection={() => sessionAction(select, label, [...edge.sessions])}
              >
                <span>{label}</span>
                <strong>{edge.count}</strong>
                <span>
                  {edge.measured ? duration(edge.gap) + (edge.measured < edge.count ? '*' : '') : '—'}
                </span>
                <small>
                  {[...edge.reasons].map(([why, count]) => why + (count > 1 ? ' ×' + count : '')).join(' · ')}
                </small>
              </MetricRow>
            )
          })}
        </div>
      ) : (
        <small>No transitions recorded yet.</small>
      )}
      {flow.edges.length > 0 && (
        <small>
          Gaps measure time between visits, including waits for input. Select a transition to see its
          sessions.
          {flow.edges.some((e) => e.measured > 0 && e.measured < e.count) &&
            ' * Some timestamps are missing.'}
        </small>
      )}
    </>
  )
}

function Outcomes({ rows, select, run }: ChartProps & { run?: Run }) {
  const row = rows[0]
  const visit =
    run &&
    [...row.turns]
      .reverse()
      .find((t) => t.role === 'testing' && !t.testPlan && !t.discussion && t.attempt === row.repairs.length)
  const turn =
    visit &&
    run?.turns?.find(
      (t) => t.role === 'testing' && t.attempt === visit.attempt && t.started === visit.started,
    )
  const videos = run && turn && turn.elapsedMs != null ? testingEvidence(run, turn)?.videos : undefined
  const signals = rows.map(deliverySignals)
  const delivered = signals.filter((s) => s.delivered).length
  const prs = signals.filter((s) => s.pr).length
  function result(
    name: string,
    match: (s: ReturnType<typeof deliverySignals>) => boolean,
    total = rows.length,
  ) {
    const matches = rows.filter((_, i) => match(signals[i]))
    return (
      <MetricRow
        variant="quiet"
        className="fm-evidence"
        disabled={!matches.length}
        selection={() => sessionAction(select, name, matches)}
      >
        <span>{name}</span>
        {metricBar(name, total ? matches.length : null, total, '#66c8ad', false, null)}
        <strong>{total ? matches.length + ' / ' + total : '—'}</strong>
      </MetricRow>
    )
  }
  return (
    <>
      <div className="fm-flow-summary">
        <span>
          <strong>{prs}</strong> PRs created
        </span>
        <span>
          <strong>{delivered - prs}</strong> {delivered - prs === 1 ? 'local delivery' : 'local deliveries'}
        </span>
        <span>
          <strong>{rows.length - delivered}</strong> undelivered
        </span>
      </div>
      <div>
        {result('Testing passed', (s) => s.tested)}
        {videos?.length && signals[0].recording != null ? (
          <MetricRow
            className="fm-evidence"
            variant="quiet"
            selection={() => sessionAction(select, 'Screen recordings', rows)}
          >
            <span>Recordings passed</span>
            {metricBar(
              'Recordings passed',
              videos.filter((v) => v.passed).length,
              videos.length,
              '#66c8ad',
              false,
              null,
            )}
            <strong>
              {videos.filter((v) => v.passed).length} / {videos.length}
            </strong>
          </MetricRow>
        ) : (
          result(
            'Sessions with passing recordings',
            (s) => s.recording === true,
            signals.filter((s) => s.recording != null).length,
          )
        )}
        {result('Review passed', (s) => s.reviewed)}
        {result('Verified deliveries', (s) => s.delivered && s.verified, delivered)}
      </div>
      <small>
        Testing and Review use the latest revision.{' '}
        {videos?.length && signals[0].recording != null
          ? 'Recordings count saved browser runs.'
          : 'Recording coverage counts sessions with a recorded outcome.'}
        {delivered
          ? ' Verified deliveries passed both stages with no failed recording.'
          : ' No delivery yet. Delivery quality is unmeasured.'}
      </small>
      {rows.length === 1 && (
        <div className="fm-flow-status">
          <strong>
            {signals[0].blocked ??
              (signals[0].pr
                ? 'PR #' + rows[0].pr
                : signals[0].delivered
                  ? 'Delivered locally'
                  : labels[rows[0].stage])}
          </strong>
          <Button variant="quiet" onClick={() => select('Session details', rows)}>
            View session details
          </Button>
        </div>
      )}
    </>
  )
}
