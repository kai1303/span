import { sessionAction } from './SessionAction'
import { ShaderGrid } from '../../design-system'
import { MetricPanel } from './MetricPanel'
import type { PeriodProps } from './FactoryOperations'
import { compact, ratio } from './metrics'
import { sessionStarts } from './operationalMetrics'

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function SessionCharts({ rows, days, now, select }: PeriodProps) {
  const { dates, weeks, cohorts } = sessionStarts(rows, now, days)
  const active = dates.filter((d) => d.rows.length).length
  const peak = Math.max(1, ...dates.map((d) => d.rows.length))
  const prs = rows.filter((r) => r.pr).length
  return (
    <div className="fm-starts" key={dates[0].start}>
      <MetricPanel heading="Session starts">
        <ShaderGrid
          label="Session starts by day"
          summary={{ value: active + '/' + days, detail: 'active days · Peak of ' + peak + ' in a day' }}
          columns={weekdays}
          rows={weeks.map((week) => ({
            name: week[0].label,
            cells: weekdays.map((name, j) => {
              const day = week.find((d) => d.weekday === j)
              if (!day) return null
              const count = day.rows.length
              return {
                level: count / peak,
                count,
                value: compact(count),
                detail: (count === 1 ? 'session' : 'sessions') + ' started · ' + name + ', ' + day.label,
              }
            }),
          }))}
          renderSelection={(i, j) => {
            const day = weeks[i].find((d) => d.weekday === j)!
            return sessionAction(select, 'Started ' + day.label, day.rows)
          }}
        />
        <small>Brighter days had more starts. Select a day to preview it.</small>
      </MetricPanel>
      <MetricPanel heading="Stage progression">
        <ShaderGrid
          label="Stage progression by start date"
          summary={{
            value: ratio(prs, rows.length) + '%',
            detail: prs + ' of ' + rows.length + ' sessions with a PR',
          }}
          columns={cohorts[0].steps.map((s) => s.name)}
          rows={cohorts.map(({ first, label, steps }) => ({
            name: first,
            cells: steps.map((step) => {
              const total = steps[0].rows.length
              if (!total) return null
              const count = step.rows.length
              const level = count / total
              return {
                level,
                count,
                value: ratio(count, total) + '%',
                detail:
                  count +
                  ' of ' +
                  total +
                  (step.name === 'PR' ? ' created a PR' : ' reached ' + step.name) +
                  ' · ' +
                  label,
              }
            }),
          }))}
          renderSelection={(i, j) => {
            const { label, steps } = cohorts[i]
            const step = steps[j]
            return sessionAction(
              select,
              label + ' · ' + (step.name === 'PR' ? 'PR created' : 'Reached ' + step.name),
              step.rows,
            )
          }}
        />
        <small>
          Share reaching each stage by start {days === 7 ? 'day' : 'week'}. Open sessions can still progress.
        </small>
      </MetricPanel>
    </div>
  )
}
