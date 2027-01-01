import { useState } from 'react'
import { ChartArea, Funnel } from 'lucide-react'
import {
  BucketGrid,
  AttemptPlot,
  ProjectionChart,
  FleetRollout,
  UsageBudget,
  DottedBars,
  ShaderGrid,
  ShaderSparkline,
  ShaderDonut,
  RankedTrends,
  ReliabilityStrip,
  AreaChart,
  FunnelChart,
  Panel,
  Switcher,
} from './design-system'

const stages = ['Intake', 'Coding', 'Testing', 'Review', 'Delivery']
const sample = Array.from({ length: 60 }, (_, i) =>
  Math.round(
    (29 + Math.sin(i * 0.48) * 12 + Math.cos(i * 0.21) * 8 + Math.sin(i * 1.7) * 5 + i * 0.22) * 1000,
  ),
)

export function IllosChartExamples() {
  const [days, change] = useState(30)
  const [rank, setRank] = useState('')
  const [attempt, pickAttempt] = useState<number | null>(null)
  const [bucket, setBucket] = useState<number | null>(null)
  const [bar, pickBar] = useState('')
  const [point, inspect] = useState<number | null>(null)
  const counts = days === 30 ? [142, 118, 112, 85, 64] : [38, 31, 28, 21, 15]
  return (
    <div id="illos-charts" style={{ marginBlock: 24 }}>
      <div className="line lib-head">
        <h2>Illos charts</h2>
        <small>Sample data</small>
        <Switcher
          fit
          className="end"
          label="Chart period"
          options={[7, 30]}
          value={days}
          optionLabel={(n) => n + ' days'}
          onChange={(value) => {
            change(value)
            pickAttempt(null)
          }}
        />
      </div>
      <div
        style={{
          display: 'grid',
          gap: 16,
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 400px), 1fr))',
        }}
      >
        <Panel id="funnel-chart" className="pane" style={{ padding: '0 18px 16px', minWidth: 0 }}>
          <div className="line lib-head">
            <Funnel />
            <h2>Session funnel</h2>
          </div>
          <FunnelChart label="Session funnel" steps={stages.map((name, i) => ({ name, count: counts[i] }))} />
        </Panel>
        <Panel id="area-chart" className="pane" style={{ padding: '0 18px 16px', minWidth: 0 }}>
          <div className="line lib-head">
            <ChartArea />
            <h2>Token usage</h2>
          </div>
          <AreaChart
            key={days}
            label="Token usage"
            unit="tokens"
            days={sample.slice(-days).map((value, i) => ({
              label: 'Dec ' + (31 - days + i),
              value,
              previous: sample[sample.length - 2 * days + i],
            }))}
          />
        </Panel>
        <Panel className="pane" id="fleet-rollout" style={{ padding: 18, minWidth: 0 }}>
          <h2>Stage completion</h2>
          <FleetRollout
            key={days}
            label="Stage completion"
            stages={stages}
            items={Array.from({ length: days * 2 }, (_, i) => ({
              id: String(i),
              name: 'Session ' + (i + 1),
              date: 'Dec ' + (31 - Math.floor(i / 2)),
              completed: i % 3 ? 5 : i % 5,
            }))}
          />
        </Panel>
        <Panel className="pane" id="usage-budget" style={{ padding: 18, minWidth: 0 }}>
          <h2>Token usage</h2>
          <UsageBudget
            key={days}
            label="Token usage"
            unit="tokens"
            baseline={days * 70000}
            format={(n) => n.toLocaleString('en-US', { notation: 'compact' })}
            categories={stages}
            points={sample.slice(-days).map((_, i) => ({
              label: 'Dec ' + (32 - days + i),
              values: stages.map((_, j) =>
                sample
                  .slice(-days)
                  .slice(0, i + 1)
                  .reduce((a, b) => a + Math.floor(b / (j + 1)), 0),
              ),
            }))}
          />
        </Panel>
        <Panel className="pane" id="shader-donut" style={{ padding: 18 }}>
          <h2>Session outcomes</h2>
          <ShaderDonut
            label="Sessions"
            data={[
              { key: 'done', label: 'Delivered', value: counts[4], color: '#66c8ad' },
              { key: 'review', label: 'In review', value: counts[3] - counts[4], color: '#9299f5' },
              { key: 'open', label: 'In progress', value: counts[0] - counts[3], color: '#dfaa68' },
            ]}
          />
        </Panel>
        <Panel className="pane" id="shader-grid" style={{ padding: 18 }}>
          <h2>Stage progression</h2>
          <ShaderGrid
            key={days}
            label="Stage progression"
            summary={{ value: String(counts[0]), detail: 'sessions started' }}
            columns={stages}
            rows={[0, 1, 2, 3].map((i) => ({
              name: 'Week ' + (i + 1),
              cells: counts.map((n, j) => {
                const count = Math.floor((n + i) / 4)
                const level = count / Math.floor((counts[0] + i) / 4)
                return {
                  count,
                  level,
                  value: Math.round(level * 100) + '%',
                  detail: count + ' reached ' + stages[j],
                }
              }),
            }))}
          />
        </Panel>
        <Panel className="pane" id="shader-sparkline" style={{ padding: 18 }}>
          <h2>Usage trend</h2>
          <small>
            {point == null
              ? 'Daily tokens'
              : 'Day ' + (point + 1) + ' · ' + sample[point].toLocaleString() + ' tokens'}
          </small>
          <ShaderSparkline values={sample.slice(0, days)} active={point} onInspect={inspect} />
        </Panel>
        <Panel className="pane" id="dotted-bars" style={{ padding: 18 }}>
          <h2>Session results</h2>
          <DottedBars
            label="Sessions"
            series={[
              { key: 'done', label: 'Done', color: '#40dec9' },
              { key: 'open', label: 'Open', color: '#a6abff' },
            ]}
            data={['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((label, i) => ({
              label,
              values: { done: 10 + i, open: 5 - i },
            }))}
            onSelect={(i, key) => pickBar(key + ' on day ' + (i + 1))}
          />
          <small>{bar}</small>
        </Panel>
        <Panel className="pane" id="ranked-trends" style={{ padding: 18 }}>
          <h2>Stage ranking</h2>
          <RankedTrends
            label="Attempts"
            items={stages.map((name, i) => ({
              name,
              value: counts[i],
              display: String(counts[i]),
              trend: sample.slice(i, i + days).map((x) => Math.round(x / (i + 1))),
            }))}
            selected={rank}
            onSelect={setRank}
          />
        </Panel>
        <Panel className="pane" id="reliability-strip" style={{ padding: 18 }}>
          <ReliabilityStrip
            heading={<h2>Daily reliability</h2>}
            caption={'Last ' + days + ' days'}
            series={['Testing', 'Review'].map((label, row) => ({
              label,
              days: Array.from({ length: days }, (_, i) => ({
                label: 'Day ' + (i + 1),
                passed: row && i % 5 === 0 ? 0 : (i + row) % 6 === 0 ? 3 : 4,
                total: row && i % 5 === 0 ? 0 : 4,
              })),
            }))}
          />
        </Panel>
        <Panel className="pane" id="attempt-plot" style={{ padding: 18 }}>
          <h2>Attempt timings</h2>
          <AttemptPlot
            label="Individual timings"
            start={new Date(2026, 11, 1).getTime()}
            end={new Date(2026, 11, days, 23).getTime()}
            points={sample
              .slice(0, days * 2)
              .map((value, i) => ({
                time: new Date(2026, 11, 1 + Math.floor(i / 2), i % 2 ? 16 : 8).getTime(),
                value,
                detail: 'Attempt ' + (i + 1) + ' · ' + value + ' ms',
              }))}
            threshold={sample.slice(0, days * 2).sort((a, b) => a - b)[Math.ceil(days * 2 * 0.95) - 1]}
            format={(v) => Math.round(v / 1000) + 's'}
            selected={attempt}
            onSelect={pickAttempt}
          />
        </Panel>
        <Panel className="pane" id="projection-chart" style={{ padding: 18 }}>
          <h2>Projected usage</h2>
          <ProjectionChart
            label="Projected usage"
            guide={days * 33000}
            format={(v) => Math.round(v / 1000) + 'K'}
            history={sample.slice(0, days).map((_, i) => sample.slice(0, i + 1).reduce((a, b) => a + b, 0))}
            projection={sample
              .slice(0, days)
              .map((_, i) => ({ label: 'Day ' + (i + 1), low:28000*(i+1), high:40000*(i+1), value: 35000 * (i + 1) }))}
          />
        </Panel>
        <Panel className="pane" id="bucket-grid" style={{ padding: 18 }}>
          <h2>Duration distribution</h2>
          <BucketGrid
            label="Duration by day"
            bands={['Over 5m', 'Up to 5m']}
            columns={counts.map((n, i) => ({ label: 'Day ' + (i + 1), counts: [i, n - i] }))}
            selected={bucket}
            onSelect={setBucket}
          />
        </Panel>
      </div>
    </div>
  )
}
