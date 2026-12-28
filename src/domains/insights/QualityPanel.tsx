import { IncidentOrigins } from './OriginPanel'
import type { useFlow } from './useFlow'
import { useMemo, useState } from 'react'
import { CircleHelp } from 'lucide-react'
import { Button, Panel, Popover, Switcher } from '../../design-system/primitives'
import { duration, timestamp } from '../operations/domain'
import { Drilldown, useDrilldown } from './Drilldown'
import { qualityCost } from './qualityCost'
import type { OverviewProps } from './Scorecard'
import type { RecordItem } from '../../workspace'
import './quality.css'

function rate(value?: number) {
  return value == null ? '—' : Number(value.toFixed(1)) + '%'
}

function readings(p: ReturnType<typeof qualityCost>['current']) {
  const releases = (label: string, rows: RecordItem[]) => ({
    label,
    rows,
    value: rate(p.deployments ? (100 * rows.length) / p.deployments : undefined),
    detail: p.deployments ? rows.length + ' / ' + p.deployments : 'No production deployments',
  })
  return [
    {
      label: 'Bug fixes and incidents',
      rows: p.repairs,
      value: rate(p.repairShare),
      detail: p.tasks
        ? p.repairs.length +
          ' / ' +
          p.tasks +
          (p.unclassified ? ' · ' + p.unclassified + ' unclassified' : '')
        : 'No completed tasks',
    },
    releases('Remediation releases', p.rework),
    releases('Rollbacks', p.rollbacks),
    {
      label: 'Incident resolution time',
      rows: p.incidents,
      value: p.elapsed == null ? '—' : duration(p.elapsed),
      detail: p.incidents.length
        ? p.incidents.length - p.open + ' resolved · ' + p.open + ' open'
        : 'No production incidents',
    },
  ]
}

export function QualityPanel({ view, data, source }: OverviewProps & { source: ReturnType<typeof useFlow> }) {
  const [mode, change] = useState('Summary')
  const { selection, select, close } = useDrilldown(mode)
  const { items, from, to, days, custom, now } = view
  const quality = useMemo(
    () => qualityCost(items, { from, to, days, custom }, data.allocation, now.getTime()),
    [items, from, to, days, custom, data.allocation, now],
  )
  const current = readings(quality.current)
  const previous = readings(quality.previous)
  const [period, index] = selection.split('/')
  const selected = (period === 'Previous' ? previous : current)[Number(index)]
  function describe(row: RecordItem) {
    const event = row.deployment ?? row.incident
    if (!event) return
    const fix = row.deployment?.fixes
    const cause = row.incident?.causedBy
    return [
      quality.names.get(event.serviceId),
      timestamp(event.at),
      row.incident
        ? row.incident.resolvedAt != null && row.incident.resolvedAt <= now.getTime()
          ? duration(row.incident.resolvedAt - event.at)
          : 'Open'
        : row.deployment?.outcome,
      fix && 'Fixes ' + (quality.names.get(fix) ?? 'incident'),
      cause && 'Caused by ' + (quality.names.get(cause) ?? 'deployment'),
    ]
      .filter(Boolean)
      .join(' · ')
  }
  return (
    <Panel className="pane ins-panel iq-cost" aria-label="Engineering quality cost">
      <div className="line ins-head">
        <h2>Engineering quality cost</h2>
        <Popover label="How quality cost works" className="quiet" trigger={<CircleHelp />}>
          {() => (
            <div className="ia-help">
              {mode === 'Incident origins' ? (
                <>
                  <h2>Incident origins</h2>
                  <p>
                    Each path counts one production incident by start date, across projects and owners. Select
                    a path to filter the list.
                  </p>
                  <p>
                    Span follows the linked deployment to a unique merge in the service repository, then to
                    tasks labeled owner/repo#123. The link shows what shipped. It cannot prove which change
                    caused the incident.
                  </p>
                  <p>Fixes may happen after the period.</p>
                </>
              ) : (
                <>
                  <h2>Quality cost</h2>
                  <p>
                    Bug fixes and incident follow-ups count once per completed task. Unclassified tasks stay
                    in the total. The share is blank if none are classified.
                  </p>
                  <p>
                    Production covers all services. Remediation releases fix linked incidents and may include
                    rollbacks. Failed pipelines are excluded.
                  </p>
                  <p>
                    Resolution time sums the duration of resolved incidents that started in the period.
                    Overlapping incidents count separately.
                  </p>
                </>
              )}
            </div>
          )}
        </Popover>
        <Switcher
          className="end"
          fit
          label="Quality view"
          options={['Summary', 'Incident origins']}
          value={mode}
          onChange={change}
        />
      </div>
      {mode === 'Incident origins' ? (
        <IncidentOrigins view={view} quality={quality} source={source} />
      ) : (
        <>
          <div className="iq-row iq-labels">
            <small>Selected tasks</small>
            <small>Current</small>
            <small>Previous</small>
          </div>
          {current.map((metric, i) => (
            <div key={metric.label}>
              {i === 1 && <small className="iq-scope">Production · All services</small>}
              <div className="iq-row">
                <span>{metric.label}</span>
                {[metric, previous[i]].map((m, j) => {
                  const label = j ? 'Previous' : 'Current'
                  const key = label + '/' + i
                  return (
                    <Button
                      key={key}
                      aria-pressed={key === selection}
                      aria-label={m.label + ', ' + label + ', ' + m.value + ', ' + m.detail}
                      onClick={() => (key === selection ? close() : select(key))}
                    >
                      <strong>{m.value}</strong>
                      {(m.value !== '—' || m.rows.length > 0) && <small>{m.detail}</small>}
                    </Button>
                  )
                })}
              </div>
            </div>
          ))}
          <Drilldown
            view={view}
            inline
            completionDetails
            describe={describe}
            title={selected && selected.label + ' · ' + period}
            rows={selected?.rows ?? []}
            close={close}
          />
        </>
      )}
    </Panel>
  )
}
