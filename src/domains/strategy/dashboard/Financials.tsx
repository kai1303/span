import { useState } from 'react'
import { BubbleChart, GroupedBars, Panel, Select, TrendChart, Treemap3D } from '../../../design-system'
import type { RecordItem } from '../../../workspace'
import { investmentReturn } from '../domain'
import { amount, realized, seats, type Totals } from './portfolio'
type Props = { data: Totals; unit: string; rows: RecordItem[]; inspect: (id: string) => void }
function Legend({ a, b }: { a: string; b: string }) {
  return (
    <div className="line st-key">
      <i />
      {a}
      <i className="mint" />
      {b}
    </div>
  )
}

export function Financials({ data, unit, rows, inspect }: Props) {
  const [analysis, choose] = useState('impact')
  const [budget, setBudget] = useState('spend')
  const { plans, funds, spend } = data
  const withEffort = plans.filter((r) => r.effortDays != null)
  const effort = withEffort.length > 0
  const capacity = rows.filter((r) => seats(r) && r.status !== 'Canceled')
  const seatsView = (budget === 'seats' || !spend.length) && capacity.length > 0
  const records = seatsView ? capacity : spend
  const actuals = plans.filter((r) => realized(r) != null)
  const returns = analysis === 'returns'
  return (
    <>
      <Panel className="pane st-plot">
        <div className="line">
          <h2>{returns ? 'Return on investment' : effort ? 'Impact vs. effort' : 'Benefit vs. cost'}</h2>
          <Select<string>
            label="Investment analysis"
            value={analysis}
            onChange={choose}
            options={[
              { label: 'Impact', value: 'impact' },
              { label: 'ROI', value: 'returns' },
            ]}
          />
        </div>
        {plans.length === 0 ? (
          <div className="st-none">No estimated returns</div>
        ) : returns ? (
          <>
            <small>
              {actuals.length} of {plans.length} with recorded actuals
            </small>
            <GroupedBars
              label="Expected and realized ROI"
              series={['Expected', 'Realized']}
              unit="%"
              data={plans.map((r) => ({ label: r.title, first: investmentReturn(r)!, second: realized(r) }))}
            />
            <Legend a="Expected" b="Realized" />
          </>
        ) : (
          <>
            <small>
              Expected benefit · {unit}
              {effort && ' · ' + withEffort.length + ' of ' + plans.length + ' estimated'}
            </small>
            <BubbleChart
              label="Expected benefit by investment"
              xLabel={effort ? 'Person-days' : 'Cost'}
              yLabel="Benefit"
              sizeLabel="Cost"
              data={(effort ? withEffort : plans).map((r) => ({
                label: r.title,
                x: effort ? r.effortDays! : r.baseline!,
                y: r.value!,
                size: r.baseline!,
              }))}
            />
            <small className="st-axis">
              {effort ? 'Effort in person-days · Size shows cost' : 'Estimated cost · ' + unit}
            </small>
          </>
        )}
      </Panel>
      <Panel className="pane st-plot">
        <div className="line">
          <h2>{seatsView ? 'Headcount capacity' : 'Budget vs. actual'}</h2>
          {capacity.length && spend.length ? (
            <Select<string>
              label="Allocation chart"
              value={budget}
              onChange={setBudget}
              options={[
                { value: 'spend', label: 'Spend' },
                { value: 'seats', label: 'Seats' },
              ]}
            />
          ) : (
            <small className="end">{seatsView ? 'Seats' : unit}</small>
          )}
        </div>
        {records.length ? (
          <>
            <small>
              {seatsView
                ? 'Filled and approved positions'
                : funds &&
                  (funds.approved ? Math.round((100 * funds.actual) / funds.approved) + '% spent · ' : '') +
                    amount(Math.abs(funds.remaining)) +
                    ' ' +
                    unit +
                    (funds.remaining < 0 ? ' over budget' : ' remaining')}
            </small>
            <Treemap3D
              label={seatsView ? 'Approved seats' : 'Approved budget'}
              unit={seatsView ? ' seats' : ' ' + unit}
              data={records.flatMap((r) =>
                r.goal != null && r.goal > 0
                  ? [
                      {
                        id: r.id,
                        label: r.title,
                        value: r.goal,
                        detail:
                          (seatsView ? 'Filled' : 'Actual') +
                          ' · ' +
                          amount(r.value) +
                          (seatsView ? '' : ' ' + unit),
                        open: () => inspect(r.id),
                      },
                    ]
                  : [],
              )}
            >
              <GroupedBars
                label={seatsView ? 'Approved and filled positions' : 'Approved and actual spend'}
                series={['Approved', seatsView ? 'Filled' : 'Actual']}
                data={records.map((r) => ({ label: r.title, first: r.goal!, second: r.value! }))}
              />
              <Legend a="Approved" b={seatsView ? 'Filled' : 'Actual'} />
            </Treemap3D>
            {seatsView &&
              records.map((r) =>
                r.history && r.history.length > 1 ? (
                  <div key={r.id}>
                    <small>{r.title}</small>
                    <TrendChart label={r.title} data={r.history} goal={r.goal} />
                  </div>
                ) : null,
              )}
          </>
        ) : (
          <div className="st-none">No spending allocations</div>
        )}
      </Panel>
    </>
  )
}
