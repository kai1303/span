import { periodInsights } from './efficiency'
import { sessionAction } from './SessionAction'
import { ChevronRight } from 'lucide-react'
import { Button } from '../../design-system'
import { MetricPanel } from './MetricPanel'
import { executionMetrics } from './executionMetrics'
import { metricBar, MetricRow } from './MetricCharts'
import { stages } from './model'
import { modelLabel } from './modelTrends'
import { type Focus, bottlenecks, elapsedParts, insights, modelRows, repairCost } from './metricAnalysis'
import {
  compact,
  duration,
  mean,
  metricLabel,
  tokenShare,
  ratio,
  roles,
  usage,
  work,
  type SessionMetric,
} from './metrics'

type Props = { rows: SessionMetric[]; select: (label: string, rows: SessionMetric[], focus?: Focus) => void }

export function Insights({ rows, select, prior }: Props & { prior: SessionMetric[] }) {
  const findings = [...periodInsights(rows, prior), ...insights(rows)]
  return (
    <MetricPanel>
      <div className="line">
        <h2>Insights</h2>
        <small>{findings.length}</small>
      </div>
      <div>
        {findings.map(({ title, description, action, matches, focus, evidence }) => (
          <Button
            key={title}
            variant="quiet"
            className="fm-finding"
            onClick={() => select(action, matches, focus)}
          >
            <span>
              <strong>
                {title}
                {evidence && <span className="fm-evidence"> · {evidence}</span>}
              </strong>
              <small>{description}</small>
            </span>
            <span>
              {action}
              <ChevronRight size={15} />
            </span>
          </Button>
        ))}
      </div>
      {!findings.length && <small>No issues identified from the available measurements.</small>}
    </MetricPanel>
  )
}

export function VerificationWork({ rows, select }: Props) {
  const stats = executionMetrics(rows)
  const max = stats.breakdown[0]?.work ?? 0
  const rates = [
    { label: 'Dependency cache hits', count: stats.hits, total: stats.installs, rows: stats.cacheRows },
    {
      label: 'First check passed after repair',
      count: stats.passed,
      total: stats.probes,
      rows: stats.probeRows,
    },
  ]
  return (
    <MetricPanel
      heading={
        <div className="line sf-wrap">
          <h2>Verification work</h2>
          <small>
            {stats.measured} of {rows.length} sessions with command data
          </small>
        </div>
      }
    >
      {stats.breakdown.length ? (
        <>
          <small>
            {stats.commands} check attempts · {stats.covered} duplicate checks avoided ·{' '}
            {duration(stats.setupMs)} spent on setup
          </small>
          <div>
            <div className="fm-stage fm-head">
              <span>Check</span>
              <span>Attempts</span>
              <span>Setup</span>
              <span>Total work</span>
            </div>
            {stats.breakdown.map((item) => (
              <MetricRow
                key={item.name}
                variant="quiet"
                className="fm-stage"
                selection={() => sessionAction(select, item.name, item.rows, { role: 'testing' })}
              >
                <span>{item.name}</span>
                <span>
                  {item.count}
                  {item.covered > 0 && (
                    <small className="fm-covered">
                      {item.covered} via {item.sources}
                    </small>
                  )}
                </span>
                {item.count ? (
                  metricBar(item.name + ' setup', item.setup, max, '#dfaa68', false, duration(item.setup))
                ) : (
                  <span>—</span>
                )}
                {item.count ? (
                  metricBar(item.name + ' work', item.work, max, '#67c6ac', false, duration(item.work))
                ) : (
                  <span>—</span>
                )}
              </MetricRow>
            ))}
          </div>
          <small>
            Work includes setup. Parallel commands overlap in real time. Combined checks count once.
          </small>
          {rates.map(
            (entry) =>
              entry.total > 0 && (
                <MetricRow
                  key={entry.label}
                  className="fm-rate"
                  variant="quiet"
                  selection={() => sessionAction(select, entry.label, entry.rows, { role: 'testing' })}
                >
                  <span>{entry.label}</span>
                  {metricBar(
                    entry.label,
                    ratio(entry.count, entry.total),
                    100,
                    '#939bf5',
                    false,
                    entry.count + ' / ' + entry.total + ' · ' + ratio(entry.count, entry.total) + '%',
                  )}
                </MetricRow>
              ),
          )}
        </>
      ) : (
        <small>
          No command measurements for this period. New Autonomous runs record setup and check times.
        </small>
      )}
      {stats.avoided != null && (
        <MetricRow
          variant="quiet"
          className="fm-rate"
          selection={() => sessionAction(select, 'Intake revisions', stats.revisionRows, { role: 'intake' })}
        >
          <span>Intake steps avoided</span>
          <span>
            {stats.avoided} across {stats.revisions} {stats.revisions === 1 ? 'revision' : 'revisions'}
          </span>
        </MetricRow>
      )}
    </MetricPanel>
  )
}

export function TimeBreakdown({ rows, select }: Props) {
  const parts = rows.flatMap((row) => {
    const value = elapsedParts(row)
    return value ? [{ ...value, row }] : []
  })
  const total = parts.reduce((sum, p) => sum + p.total, 0)
  const items = [
    ['active', 'Agent work', '#939bf5'],
    ['testing', 'Testing', '#67c6ac'],
    ['queue', 'Queue', '#6dd9e1'],
    ['approval', 'Human decisions', '#dfaa68'],
    ['other', 'Other time', 'var(--muted)'],
  ] as const
  const stages = bottlenecks(rows)
  return (
    <>
      <MetricPanel
        heading={
          <div className="line sf-wrap">
            <h2>Stage bottlenecks</h2>
            <small>Ranked by total work</small>
          </div>
        }
      >
        <div>
          <div className="fm-stage fm-head">
            <span>Stage</span>
            <span>Avg. time</span>
            <span>Work share</span>
            <span>Retries</span>
          </div>
          {stages.map(({ name, role, measured, avg, repeated, color, share }) => (
            <MetricRow
              variant="quiet"
              key={role}
              className="fm-stage"
              disabled={!measured.length}
              selection={() =>
                sessionAction(
                  select,
                  name + ' · Longest first',
                  [...measured].sort((a, b) => work(b, role)! - work(a, role)!),
                  { role },
                )
              }
            >
              <span>{name}</span>
              {metricBar(
                name + ' average',
                avg,
                Math.max(...stages.map((s) => s.avg ?? 0)),
                color,
                false,
                duration(avg),
              )}
              {metricBar(name + ' work share', share, 100, color, false, metricLabel(share, 'percent'))}
              {metricBar(
                name + ' retries',
                ratio(repeated.length, measured.length),
                100,
                '#dfaa68',
                false,
                repeated.length +
                  ' / ' +
                  measured.length +
                  ' · ' +
                  ratio(repeated.length, measured.length) +
                  '%',
              )}
            </MetricRow>
          ))}
        </div>
        <small>Stage totals include parallel work. Select a stage to see its slowest sessions.</small>
      </MetricPanel>
      <MetricPanel
        heading={
          <div className="line sf-wrap">
            <h2>Time to delivery</h2>
          </div>
        }
      >
        {parts.length ? (
          <>
            <div>
              {items.map(([key, label, color]) => {
                const share = ratio(
                  parts.reduce((s, p) => s + p[key], 0),
                  total,
                )
                return (
                  <MetricRow
                    key={key}
                    className="fm-time"
                    variant="quiet"
                    selection={() =>
                      sessionAction(
                        select,
                        label + ' · Longest first',
                        [...parts].sort((a, b) => b[key] - a[key]).map((p) => p.row),
                        { part: key },
                      )
                    }
                  >
                    {label}
                    {metricBar(
                      label,
                      share,
                      100,
                      color,
                      false,
                      duration(mean(parts.map((p) => p[key]))) + ' · ' + share + '%',
                    )}
                  </MetricRow>
                )
              })}
            </div>
            <small>
              Share of total delivery time. Concurrent work counts once. Other time includes setup and gaps
              between stages.
            </small>
          </>
        ) : (
          <small>New deliveries with queue and stage timestamps will appear here.</small>
        )}
      </MetricPanel>
    </>
  )
}

export function TokenCosts({ rows, select }: Props) {
  const repairs = repairCost(rows)
  const failed = rows.filter((r) => r.stage === 'failed' || r.stage === 'cancelled')
  const lost = usage(failed)
  const total = usage(rows)
  const completed = rows.filter((r) => r.stage === 'approved' && usage([r]).complete != null)
  const top = completed.length ? Math.max(...completed.map((r) => usage([r]).complete!)) : null
  return (
    <MetricPanel heading="Share of token usage">
      <div>
        {[
          {
            name: 'Repair overhead',
            value: repairs.value,
            partial: repairs.partial,
            matches: repairs.sessions,
            focus: { repair: true },
          },
          {
            name: 'Failed or cancelled',
            value: failed.length ? lost.value : 0,
            partial: !!lost.missing,
            matches: failed,
          },
          {
            name: 'Largest delivery',
            value: top,
            partial: false,
            matches: completed.filter((r) => usage([r]).complete === top),
          },
        ].map(({ name, value, partial, matches, focus }) => (
          <MetricRow
            key={name}
            className="fm-time"
            variant="quiet"
            disabled={!matches.length}
            selection={() => sessionAction(select, name, matches, focus)}
          >
            <span>{name}</span>
            {metricBar(
              name,
              total.value ? value : null,
              total.value ?? 0,
              '#dfaa68',
              partial || !!total.missing,
              tokenShare(value, total.value),
            )}
          </MetricRow>
        ))}
      </div>
      <small>Bars show shares of measured tokens. Repairs may overlap with other categories.</small>
    </MetricPanel>
  )
}

export function Models({
  stage,
  groups,
  select,
}: Pick<Props, 'select'> & { stage: string; groups: ReturnType<typeof modelRows> }) {
  const role = roles[stages.findIndex((s) => s.name === stage)]
  return (
    <MetricPanel
      heading={
        <div className="line sf-wrap">
          <h2>Model performance · {stage}</h2>
          <small>By starting model and effort</small>
        </div>
      }
    >
      {groups.length ? (
        <div className="fm-scroll">
          <div className="fm-model fm-head">
            <span>Model · Effort</span>
            <span>Sessions</span>
            <span>Avg. tokens</span>
            <span>Avg. time</span>
            <span>First pass</span>
            <span>Retried</span>
            <span>Failed</span>
          </div>
          {groups.map((g) => (
            <MetricRow
              className="fm-model"
              variant="quiet"
              key={JSON.stringify([g.model, g.effort])}
              aria-label={g.model + ' ' + g.effort}
              selection={() =>
                sessionAction(select, stage + ' · ' + modelLabel(g.model) + ' · ' + g.effort, g.rows, {
                  role,
                })
              }
            >
              <span>
                <strong>{modelLabel(g.model)}</strong>
                <small>{g.effort}</small>
              </span>
              {metricBar('Sessions', g.rows.length, Math.max(...groups.map((d) => d.rows.length)))}
              {metricBar(
                'Average tokens',
                g.avgTokens,
                Math.max(...groups.map((d) => d.avgTokens ?? 0)),
                '#ad9af2',
                g.measured !== g.rows.length,
                compact(g.avgTokens),
              )}
              {metricBar(
                'Average time',
                g.avgTime,
                Math.max(...groups.map((d) => d.avgTime ?? 0)),
                '#6dd9e1',
                false,
                duration(g.avgTime),
              )}
              {metricBar(
                'First pass',
                g.first.percent,
                100,
                '#66c8ad',
                false,
                metricLabel(g.first.percent, 'percent'),
              )}
              {metricBar(
                'Retried',
                ratio(g.retries, g.rows.length),
                100,
                '#dfaa68',
                false,
                ratio(g.retries, g.rows.length) + '%',
              )}
              {metricBar(
                'Failed',
                ratio(g.failures, g.rows.length),
                100,
                '#f08e8e',
                false,
                ratio(g.failures, g.rows.length) + '%',
              )}
            </MetricRow>
          ))}
        </div>
      ) : (
        <p>
          No recorded model for {stage} in completed, review-ready or stopped sessions. Automated steps have
          no model.
        </p>
      )}
      <small>
        Compare bars within each column. Averages include retries. First pass, retries and failures show
        rates. Task difficulty varies.
      </small>
    </MetricPanel>
  )
}
