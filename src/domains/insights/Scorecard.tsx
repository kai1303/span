import { Button, Panel, TrendChart } from '../../design-system'
import { Drilldown, useDrilldown } from './Drilldown'
import { pulseName, type OverviewData } from './overviewData'
import type { InsightProps } from './Summary'

export type OverviewProps = { view: InsightProps; data: OverviewData }
export function Scorecard({ view, data }: OverviewProps) {
  const { selection, select, close } = useDrilldown()
  const { done, prior, deadlines, overdue, historical, pulses, readings, buckets } = data
  const pulse = pulses.length === 1 ? pulses[0] : undefined
  const count = readings.length
  const delta = done.length - prior.length
  const cards = [
    {
      label: 'Throughput',
      value: done.length,
      context: (delta > 0 ? '+' : '') + delta + ' vs prior ' + view.days + 'd',
      rows: done,
      points: done.length ? buckets : [],
    },
    {
      label: 'On-time finishes',
      value: deadlines.rate == null ? '—' : deadlines.rate + '%',
      context: deadlines.dated.length
        ? deadlines.onTime.length + ' of ' + deadlines.dated.length + ' dated completions'
        : 'No dated completions',
      rows: deadlines.dated,
      points: buckets.flatMap((b) => (b.rate == null ? [] : [{ date: b.date, value: b.rate }])),
    },
    historical
      ? {
          label: 'Completed late',
          value: deadlines.late.length,
          context: 'Past due date',
          rows: deadlines.late,
        }
      : {
          label: 'Overdue now',
          value: overdue.length,
          context: overdue.length ? data.ages[0].rows.length + ' overdue 1–7 days' : 'No past-due work',
          rows: overdue,
        },
    {
      label: 'Team pulse',
      value: pulse ? pulse.mean!.toFixed(1) + ' / 5' : count || '—',
      context: pulse ? pulseName(pulse.label) : count ? 'Team check-ins' : 'No team check-ins',
      rows: readings,
      points: pulse?.data,
    },
  ]
  const current = cards.find((c) => c.label === selection)
  return (
    <div>
      <Panel className="pane io-score">
        {cards.map((c) => (
          <Button
            key={c.label}
            aria-pressed={selection === c.label}
            onClick={() => (selection === c.label ? close() : select(c.label))}
          >
            <span className="metric-label">{c.label}</span>
            <div className="line">
              <strong>{c.value}</strong>
              {c.points && c.points.length > 1 && (
                <div className="io-spark">
                  <TrendChart compact label={c.label + ' trend'} data={c.points} />
                </div>
              )}
            </div>
            <small>{c.context}</small>
          </Button>
        ))}
      </Panel>
      <Drilldown
        view={view}
        title={
          current?.label === 'On-time finishes'
            ? 'Dated completions · ' +
              deadlines.onTime.length +
              ' on time · ' +
              deadlines.late.length +
              ' late'
            : current?.label
        }
        rows={current?.rows ?? []}
        close={close}
      />
    </div>
  )
}
