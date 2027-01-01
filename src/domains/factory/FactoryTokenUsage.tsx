import { sessionAction } from './SessionAction'
import { useMemo, useState } from 'react'
import { ChartNoAxesCombined } from 'lucide-react'
import { Switcher, UsageBudget } from '../../design-system'
import { MetricPanel } from './MetricPanel'
import { roles } from './metrics'
import { stages } from './model'
import type { usageTrends } from './dailyMetrics'
import { OverviewPlot, type PlotControls } from './OverviewPlot'
import { TokenForecast } from './TokenForecast'
import { tokenBudget } from './tokenBudget'

const names = stages.map((stage) => stage.name)
const format = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format

const modes = ['Cumulative', 'Daily', 'Forecast'] as const

export function FactoryTokenUsage({
  trend,
  ...controls
}: PlotControls & { trend: ReturnType<typeof usageTrends>[number] }) {
  const [mode, switchMode] = useState<(typeof modes)[number]>('Cumulative')
  const days = trend.current.dates.length
  const budget = useMemo(() => tokenBudget(trend.current.source, trend.prior.source, days), [trend, days])
  const [guide, setGuide] = useState<number | null>(null)
  const partial = budget.points.at(-1)?.partial
  return (
    <MetricPanel
      className="fm-token-budget"
      heading={
        <div className="line">
          <ChartNoAxesCombined />
          <h2>Token usage</h2>
          <small>
            {days} days{partial ? ' · Partial' : ''}
          </small>
          <Switcher label="Token view" options={modes} value={mode} onChange={switchMode} fit />
        </div>
      }
    >
      <div hidden={mode !== 'Cumulative'}>
        {budget.measured ? (
          <UsageBudget
            label="Token usage"
            unit="tokens"
            categories={names}
            points={budget.points}
            baseline={budget.baseline}
            onGuideChange={setGuide}
            format={format}
            renderDaySelection={(i) =>
              mode === 'Cumulative' &&
              sessionAction(
                controls.select,
                'Token usage through ' + budget.points[i].label,
                trend.current.range(0, i).sessions,
              )
            }
            renderSelection={(index) => {
              if (mode !== 'Cumulative') return null
              const role = roles[index]
              const sessions = new Set(
                trend.current.source.calendar.flatMap((day) =>
                  day.entries
                    .filter((entry) => (entry.tokensByStage?.[role] ?? 0) > 0)
                    .map((entry) => entry.row),
                ),
              )
              return sessionAction(controls.select, names[index] + ' tokens', [...sessions], { role })
            }}
          />
        ) : (
          <p>No measured tokens could be linked to visits in this period.</p>
        )}
        <small className="fm-budget-note">
          {partial ? 'Some usage is missing. ' : ''}Cumulative by visit date. The guide never pauses work or
          changes billing.
        </small>
      </div>
      {mode === 'Forecast' && (
        <TokenForecast budget={budget} endDate={trend.current.source.endDate} guide={guide} format={format} />
      )}
      {mode === 'Daily' && <OverviewPlot trends={[trend]} {...controls} />}
    </MetricPanel>
  )
}
