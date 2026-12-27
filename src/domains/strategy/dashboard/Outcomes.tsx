import { useState } from 'react'
import { Button, Donut3D, Panel, Select, TrendChart } from '../../../design-system'
import type { SummaryProps } from '../../contracts'
import { Health } from '../objectives/Progress'
import { progressSeries } from './series'
import { allocation, type Portfolio, type Totals } from './portfolio'

type Props = Pick<SummaryProps, 'create' | 'today'> & {
  data: Totals
  index: Portfolio
  unit: string
  inspect: (id: string) => void
}
export function Outcomes({ create, today, data, index, unit, inspect }: Props) {
  const [selected, pick] = useState('')
  const { goals, plans } = data
  const current = goals.find((r) => r.id === selected) ?? goals[0]
  const detail = current && index.objectives.details.get(current.id)
  const series = current && progressSeries(current, today)
  return (
    <>
      <Panel className="pane st-plot">
        <div className="line">
          <h2>Objective progress</h2>
          {detail && (
            <span className="end">
              <Health value={detail.health} />
            </span>
          )}
        </div>
        {current && detail && series ? (
          <>
            {goals.length > 1 ? (
              <Select<string>
                label="Chart objective"
                value={current.id}
                onChange={pick}
                options={goals.map((g) => ({ value: g.id, label: g.title }))}
              />
            ) : (
              <Button
                data-record-link={current.id}
                className="st-jump clip"
                onClick={() => inspect(current.id)}
              >
                {current.title}
              </Button>
            )}
            <TrendChart
              label={current.title}
              data={series.points}
              guide={series.guide}
              unit="%"
              bounds={[0, 100]}
            />
            <div className="line st-key">
              <i />
              Actual {detail.score}%
              {detail.expected != null && (
                <>
                  <i className="forecast" />
                  Expected {detail.expected}%
                </>
              )}
            </div>
          </>
        ) : (
          <div className="st-none">
            <Button variant="pill" onClick={() => create('objective')}>
              + New objective
            </Button>
          </div>
        )}
      </Panel>
      <Panel className="pane st-plot">
        <div className="line">
          <h2>Investment allocation</h2>
          <small className="end">{unit}</small>
        </div>
        <small>Estimated cost by objective</small>
        {plans.length ? (
          <Donut3D label={'Investment by objective in ' + unit} data={allocation(plans, index.links)} />
        ) : (
          <div className="st-none">No cost estimates</div>
        )}
      </Panel>
    </>
  )
}
