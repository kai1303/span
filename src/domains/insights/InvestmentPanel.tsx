import { useMemo, useState } from 'react'
import { CircleHelp, Sparkles } from 'lucide-react'
import {
  Button,
  Panel,
  Popover,
  ProgressBar,
  SankeyChart,
  Switcher,
  flowSelection,
  sankeyLayout,
} from '../../design-system'
import { moveDay } from '../../design-system/dates'
import { shortDay } from './activitySeries'
import { Drilldown, useDrilldown } from './Drilldown'
import { investmentFlow } from './investment'
import type { OverviewProps } from './Scorecard'
import './investment.css'

const percent = (value?: number) => (value == null ? '—' : Number(value.toFixed(1)) + '%')

export function InvestmentPanel({ view, data, onClassify }: OverviewProps & { onClassify: () => void }) {
  const [mode, setMode] = useState('Allocation')
  const { selection, select, close } = useDrilldown(mode)
  const { allocation, allProjects } = data
  const { current, previous, groups } = allocation
  const layout = useMemo(
    () => (mode === 'Flow' ? sankeyLayout(investmentFlow(allocation, allProjects)) : undefined),
    [mode, allocation, allProjects],
  )
  const flow = layout && flowSelection(layout, selection)
  const ids = new Set(flow?.ids)
  const [period, label] = /^(previous|current):/.test(selection) ? selection.split(':') : []
  const group = groups.find((g) => g.label === label)
  const prior = period === 'previous'
  const rows = flow
    ? current.filter((r) => ids.has(r.id))
    : prior
      ? (group?.previous ?? previous)
      : (group?.current ?? current)
  const dates = prior ? [moveDay(view.from, -view.days), moveDay(view.from, -1)] : [view.from, view.to]
  const title = flow?.label ?? (label && label + ' · ' + dates.map(shortDay).join(' – '))
  function pick(key: string) {
    if (selection === key) close()
    else select(key)
  }
  const start = shortDay(moveDay(view.from, -view.days))
  const end = shortDay(moveDay(view.from, -1))
  return (
    <Panel className="pane ins-panel ia-investment" aria-label="Engineering investment">
      <div className="line ins-head">
        <h2>Engineering investment</h2>
        <Popover label="How allocation works" className="quiet" trigger={<CircleHelp />}>
          {() => (
            <div className="ia-help">
              <h2>How allocation works</h2>
              <p>
                Each completed task counts once. Shares reflect task counts. Each task has the same weight.
                The previous period covers {start} – {end}.
              </p>
              <p>
                Use one work label per task. Feature, Bug, Technical debt, Maintenance and Incident are
                supported. A linked incident takes priority.
              </p>
              <p>
                Missing or conflicting categories stay unclassified. Open the evidence to update task labels.
              </p>
            </div>
          )}
        </Popover>
        <Switcher
          className="end"
          fit
          label="Investment view"
          options={['Allocation', 'Flow']}
          value={mode}
          onChange={setMode}
        />
      </div>
      <div className="line ia-totals">
        <Button
          variant="quiet"
          aria-pressed={selection === 'current:All tasks'}
          onClick={() => pick('current:All tasks')}
        >
          {current.length} completed tasks
        </Button>
        <Button
          variant="quiet"
          aria-pressed={selection === 'previous:All tasks'}
          onClick={() => pick('previous:All tasks')}
        >
          {previous.length} previous · {start} – {end}
        </Button>
        {!!allocation.candidates.length && (
          <Button variant="pill" className="end" onClick={onClassify}>
            <Sparkles />
            Classify with AI
          </Button>
        )}
      </div>
      {layout ? (
        current.length ? (
          <SankeyChart
            layout={layout}
            selected={flow?.key ?? ''}
            onSelect={select}
            label="Completed tasks by project, category and delivery timing"
            headings={['Project', 'Category', 'Timing']}
          />
        ) : (
          <small>No completed tasks to trace in this period.</small>
        )
      ) : !current.length && !previous.length ? (
        <small>Complete a task with a work label to see its share here.</small>
      ) : (
        <div className="ia-table">
          <div className="ia-line">
            <small>Work category</small>
            <small>Current</small>
            <small>Previous</small>
          </div>
          {groups.map((g) => (
            <div className="ia-line" key={g.label}>
              <Button
                className="ia-current"
                aria-label={g.label + ', current, ' + g.current.length + ' tasks, ' + percent(g.share)}
                aria-pressed={selection === 'current:' + g.label}
                onClick={() => pick('current:' + g.label)}
              >
                <span>{g.label}</span>
                <ProgressBar role="meter" label={g.label} value={g.share ?? null} color={g.color} />
                <span>{g.current.length}</span>
                <strong>{percent(g.share)}</strong>
              </Button>
              <Button
                className="ia-previous"
                aria-label={g.label + ', previous, ' + g.previous.length + ' tasks, ' + percent(g.priorShare)}
                aria-pressed={selection === 'previous:' + g.label}
                onClick={() => pick('previous:' + g.label)}
              >
                {percent(g.priorShare)}
              </Button>
            </div>
          ))}
        </div>
      )}
      <Drilldown view={view} inline completionDetails title={title} rows={rows} close={close} />
    </Panel>
  )
}
