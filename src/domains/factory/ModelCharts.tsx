import { ModelEfficiency } from './EfficiencyCharts'
import { sessionAction } from './SessionAction'
import { motion } from 'motion/react'
import { useState } from 'react'
import { useControlMotion, RankedTrends, ReliabilityStrip, Switcher } from '../../design-system'
import { MetricPanel } from './MetricPanel'
import type { PeriodProps } from './FactoryOperations'
import { TrendCharts } from './FactoryUsageCharts'
import { Models } from './MetricDetails'
import { modelRows } from './metricAnalysis'
import { buckets, metricLabel, roles, type SessionMetric } from './metrics'
import { stages } from './model'
import { modelRanking, modelUsage, rankings, totals } from './modelTrends'

type Props = PeriodProps & {
  prior: SessionMetric[]
  stage: string
  setStage: (stage: string) => void
}

export function ModelCharts({ rows, prior, days, now, stage, setStage, select }: Props) {
  const { update } = useControlMotion()
  const [sort, rank] = useState<(typeof rankings)[number]>('Tokens')
  const [measure, show] = useState<(typeof totals)[number]>('Tokens')
  const [selected, choose] = useState('')
  const role = roles[stages.findIndex((s) => s.name === stage)]
  const dates = buckets([], now, days)
  const groups = modelRows(rows, role)
  const items = modelRanking(groups, now, days, sort)
  const active = items.find((item) => item.name === selected)
  const previous = modelRows(prior, role).filter(
    (group) => !active || (group.model === active.group.model && group.effort === active.group.effort),
  )
  const trend = modelUsage(active ? [active.group] : groups, previous, now, days, measure)
  const basis =
    sort === 'First pass'
      ? 'Reviewed sessions without repairs'
      : sort === 'Retries'
        ? 'Share of sessions with a stage retry'
        : 'Average per measured session'
  return (
    <>
      <motion.div className="line sf-wrap fm-model-stage" {...update}>
        <h2>Compare models</h2>
        <Switcher
          label="Model stage"
          options={stages.map((s) => s.name)}
          value={stage}
          fit
          onChange={(next) => {
            setStage(next)
            choose('')
            select('', [])
          }}
        />
      </motion.div>
      {items.length > 0 && (
        <>
          <MetricPanel
            className="fm-model-ranking"
            onKeyDown={(e) => {
              if (e.key === 'Escape') choose('')
            }}
            heading={
              <div className="line sf-wrap">
                <h2>Model ranking</h2>
                <Switcher label="Rank models by" options={rankings} value={sort} onChange={rank} fit />
              </div>
            }
          >
            <RankedTrends
              label={stage + ' models by ' + sort}
              items={items}
              describe={(index, v) =>
                dates[index].label +
                ' · ' +
                (v == null
                  ? 'No measurement'
                  : metricLabel(v, sort === 'Tokens' ? 'tokens' : sort === 'Time' ? 'duration' : 'percent'))
              }
              selected={active?.name}
              onSelect={(name) => choose(name === selected ? '' : name)}
            />
            <div className="line sf-wrap">
              <small>{basis} · Highest first</small>
              <small>Select a row to focus the usage chart.</small>
              {active && sessionAction(select, stage + ' · ' + active.name, active.group.rows, { role })}
            </div>
          </MetricPanel>
          <ModelEfficiency key={stage} {...{ items, stage, select }} />
          <TrendCharts
            key={stage + selected}
            title={active ? active.name + ' usage' : 'Model usage · ' + stage}
            days={days}
            trends={[trend]}
            control={
              <Switcher label="Model usage metric" options={totals} value={measure} onChange={show} fit />
            }
            select={(label, matches) =>
              select([stage, active?.name, label].filter(Boolean).join(' · '), matches, { role })
            }
          />
          <MetricPanel>
            <ReliabilityStrip
              key={stage}
              heading={<h2>Model reliability · {stage}</h2>}
              caption={'By session start · ' + days + ' days'}
              series={items.map(({ name, group, reliability }) => ({
                label:
                  name + ' · ' + group.retries + (group.retries === 1 ? ' retry session' : ' retry sessions'),
                days: reliability,
                renderSelection: (i) =>
                  sessionAction(
                    select,
                    stage + ' · ' + name + ' · ' + reliability[i].label,
                    reliability[i].rows,
                    { role },
                  ),
              }))}
            />
            <small>
              Passed means the session passed Review, including after retries. Amber marks days with failed
              sessions. Gaps have no known outcome.
            </small>
          </MetricPanel>
        </>
      )}
      <Models key={stage} {...{ stage, groups, select }} />
    </>
  )
}
