import { useMemo, useState } from 'react'
import { ProjectionChart, Switcher } from '../../design-system'
import { tokenForecast, type tokenBudget } from './tokenBudget'

type Props = {
  budget: ReturnType<typeof tokenBudget>
  endDate: string
  guide: number | null
  format: (value: number) => string
}
const rates = [75, 100, 125] as const
export function TokenForecast({ budget, endDate, guide, format }: Props) {
  const [pace, adjust] = useState<(typeof rates)[number]>(100)
  const trend = useMemo(() => tokenForecast(budget, endDate, guide, pace), [budget, endDate, guide, pace])
  if (!trend)
    return (
      <small>
        Forecast unavailable. This period needs complete token data and at least one measured day before
        today.
      </small>
    )
  const days = trend.history.length
  const last = trend.projection.at(-1)!
  return (
    <>
      <div className="line sf-wrap">
        <div role="status">
          <strong className="fm-forecast-total">{format(trend.total)}</strong> tokens over the next {days}{' '}
          days
          <div>
            <small>
              {format(trend.rate)}/day ·{' '}
              {guide == null
                ? 'Budget guide off'
                : trend.crossing
                  ? 'Projected to reach the guide on ' + trend.crossing
                  : 'Projected to stay below the guide'}
            </small>
          </div>
        </div>
        <Switcher
          label="Projected daily usage"
          fit
          value={pace}
          options={rates}
          onChange={adjust}
          optionLabel={(n) => (n === 100 ? 'Current pace' : n < 100 ? '−25%' : '+25%')}
        />
      </div>
      <ProjectionChart
        label="Projected cumulative tokens"
        history={trend.history}
        projection={trend.projection}
        guide={guide}
        scaleMax={(last.high * 125) / pace}
        format={format}
      />
      <small>
        Shaded range {format(last.low)}–{format(last.high)} tokens · Middle 80% of 400 simulations. Based on
        the last {days - 1} complete calendar days, including idle days. The projection starts at zero
        tomorrow{guide == null ? '.' : ' with the same budget guide.'}
      </small>
    </>
  )
}
