import { useState } from 'react'
import { Button, Panel, Select, StackedBarChart, Switcher } from '../../../design-system'
import { shortDay } from '../../insights/activitySeries'
import { example } from '../../workspace/repository'
import { activityTrend } from './chartData'
import { Sources } from './Sources'
import type { Insights } from './evidence'
import type { MemberProps } from './MemberInsights'

const options = ['Tasks completed', 'PRs merged', 'PRs reviewed']
const series = [{ key: 'count', label: 'Recorded activity', color: 'var(--positive)' }]
export function MemberTrend({ data, linked, view }: { data: Insights; linked: boolean; view: MemberProps }) {
  const [mode, change] = useState(options[0])
  const [selected, select] = useState('')
  const metric = data.metrics.find((m) => m.label === (linked ? mode : options[0]))!
  const current = metric.rows.length,
    prior = metric.previous.rows.length
  const trend = activityTrend(data.current, metric.rows, metric.previous.rows, view.item.daysOff)
  const populated = trend.data.filter((d) => d.rows.length)
  const bucket = populated.find((b) => b.label === selected)
  const description = metric.github ? metric.label : 'tasks completed'
  const period = trend.width === 1 ? 'day' : '5 days'
  return (
    <Panel className="oo-section pi-trend" aria-label="Activity trend">
      <div className="line pi-tools">
        <h2>Activity trend</h2>
        {linked && (
          <Switcher
            className="end"
            fit
            label="Trend measure"
            options={options}
            value={mode}
            onChange={(value) => {
              select('')
              change(value)
            }}
          />
        )}
      </div>
      <div className="line pi-tools">
        <strong>
          {current} {current === 1 ? description.replace('tasks', 'task').replace('PRs', 'PR') : description}
        </strong>
        <small>{prior} in the previous period</small>
      </div>
      <small className="pi-baseline">
        Previous average · {+trend.baseline.toFixed(2)} per {period}
        {metric.github ? ' · Sampled GitHub history' : ''}
      </small>
      {current || prior ? (
        <StackedBarChart
          key={metric.label}
          label={metric.label + ' over time'}
          integers
          height={180}
          data={trend.data}
          series={series}
          baseline={trend.baseline}
          onSelect={(i) => {
            const entry = trend.data[i]
            select(entry.label === selected ? '' : entry.label)
          }}
        />
      ) : (
        <small>No activity recorded for either period.</small>
      )}
      {!!trend.daysOff.length && <small>Recorded days off · {trend.daysOff.map(shortDay).join(', ')}</small>}
      {!!populated.length && (
        <div className="line pi-tools">
          <Select<string>
            label="Inspect activity"
            value={bucket?.label ?? ''}
            options={[
              { label: 'Inspect a date', value: '' },
              ...populated.map((b) => ({ label: b.label + ' · ' + b.rows.length, value: b.label })),
            ]}
            onChange={select}
          />
          <Button variant="quiet" disabled={!current} onClick={() => select(selected === 'all' ? '' : 'all')}>
            View all {current}
          </Button>
        </div>
      )}
      {(bucket || selected === 'all') && (
        <Sources
          title={metric.label + (bucket ? ' · ' + bucket.label : '')}
          rows={bucket?.rows ?? metric.rows}
          open={view.open}
          close={() => select('')}
          example={example}
        />
      )}
    </Panel>
  )
}
