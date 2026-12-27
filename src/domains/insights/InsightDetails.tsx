import { ChevronRight } from 'lucide-react'
import { Anchor, Button, Panel, ProgressBar, TrendChart } from '../../design-system'
import { Drilldown, useDrilldown } from './Drilldown'
import { IndicatorStrip } from './IndicatorStrip'
import { pulseName } from './overviewData'
import { insightsPath } from './view'
import type { OverviewProps } from './Scorecard'

export function InsightDetails({ view, data }: OverviewProps) {
  const { selection, select, close } = useDrilldown()
  const {
    historical,
    ages,
    pulses,
    metrics,
    readings,
    changes,
    decisions,
    turnaround,
    overdue,
    done,
    buckets,
  } = data
  const range = view.custom ? view : view.days
  const speed = buckets
    .filter((b) => b.decisions.length)
    .map((b) => ({ date: b.date, value: b.elapsed / b.decisions.length }))
  const closed = done.filter((r) => r.kind === 'decision')
  const decision = {
    label: turnaround == null ? 'Decisions closed' : 'Decision turnaround',
    rows: turnaround == null ? closed : decisions,
  }
  const rows = [...ages, ...pulses, decision].find((r) => r.label === selection)?.rows
  const change = changes.find((_, i) => selection === 'change' + i)
  return (
    <>
      <div className="ins-pair io-details">
        <Panel className="pane ins-panel">
          <div className="line ins-head">
            <h2>Delivery timing</h2>
          </div>
          {!historical && (
            <>
              <small>Overdue today · {overdue.length}</small>
              {ages.map((a) => (
                <Button key={a.label} className="ins-meter" onClick={() => select(a.label)}>
                  <span>{a.label}</span>
                  <ProgressBar label={a.label} value={(100 * a.rows.length) / (overdue.length || 1)} />
                  <span>{a.rows.length}</span>
                </Button>
              ))}
            </>
          )}
          <Button className="line ins-row" onClick={() => select(decision.label)}>
            {decision.label}
            {speed.length > 1 && (
              <div className="io-spark">
                <TrendChart compact label="Mean days to decision" data={speed} />
              </div>
            )}
            <span className="end">
              {turnaround == null ? closed.length : turnaround.toFixed(1) + 'd avg'}
            </span>
            <ChevronRight />
          </Button>
          {turnaround != null && (
            <small>
              {decisions.length} of {closed.length} decisions have start and completion dates
            </small>
          )}
        </Panel>
        <Panel className="pane ins-panel">
          <div className="line ins-head">
            <h2>Team pulse</h2>
            <Anchor className="quiet end" href={'#/' + insightsPath('health', range)}>
              Team health <ChevronRight />
            </Anchor>
          </div>
          <small>
            Whole team · {readings.length} check-in{readings.length === 1 ? '' : 's'}
          </small>
          {pulses.map((p) => (
            <Button key={p.label} className="ins-meter" onClick={() => select(p.label)}>
              <span>{pulseName(p.label)}</span>
              {p.data.length > 1 ? (
                <div className="ins-spark">
                  <TrendChart compact label={pulseName(p.label)} data={p.data} bounds={[1, 5]} />
                </div>
              ) : (
                <ProgressBar label={pulseName(p.label)} value={20 * p.mean!} />
              )}
              <span>{p.mean!.toFixed(1)} / 5</span>
            </Button>
          ))}
        </Panel>
      </div>
      {rows && <Drilldown view={view} title={pulseName(selection)} rows={rows} close={close} />}
      <IndicatorStrip {...view} metrics={metrics} />
      {!!changes.length && (
        <Panel className="pane ins-panel">
          <div className="line ins-head">
            <h2>Changes to review</h2>
            <small>{changes.length}</small>
          </div>
          {changes.map((c, i) => (
            <Button className="line ins-row" key={i} onClick={() => select('change' + i)}>
              <span className="clip">{c.title}</span>
              <small className="end" data-late>
                {c.detail}
              </small>
              <ChevronRight />
            </Button>
          ))}
          <Drilldown inline view={view} title={change?.title} rows={change?.rows ?? []} close={close} />
        </Panel>
      )}
    </>
  )
}
