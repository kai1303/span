import { useReadingView } from '../../readingView'
import { useId, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import {
  Anchor,
  Button,
  DatePicker,
  MotionButton,
  Panel,
  Switcher,
  TrendChart,
  EmptyState,
  Tooltip,
} from '../../design-system'
import { moveDay } from '../../design-system/dates'
import { useControlMotion } from '../../design-system/motion'
import type { SummaryProps } from '../contracts'
import { insightView } from '../insights/view'
import { servicePath } from './service'
import { operationsPath } from './deployments'
import { catalog } from './catalog'
import { duration, timestamp } from './domain'
import { Scope } from './Operations'
import { dora, definitions, formatMetric, trend } from './dora'

const metrics = ['Frequency', 'Lead time', 'Failure rate', 'Recovery', 'Rework'] as const
const icons = {
  Frequency: workspaceGlyphs.deployments,
  'Lead time': workspaceGlyphs.time,
  'Failure rate': workspaceGlyphs.risks,
  Recovery: workspaceGlyphs.resume,
  Rework: workspaceGlyphs['pull-requests'],
}
const sections = [
  'Production releases',
  'Commit to production',
  'Failed changes',
  'Recovered deployments',
  'Remediation releases',
]
const plotLabels = ['Releases', 'Median lead time', 'Failure rate', 'Median recovery time', 'Rework rate']

export function Dora({
  query = '',
  today,
  items,
  go,
  open,
  now,
  serviceId,
}: Pick<SummaryProps, 'today' | 'items' | 'go' | 'open'> & {
  query?: string
  now: number
  serviceId?: string
}) {
  const c = useMemo(() => catalog(items, now), [items, now])
  const params = new URLSearchParams(query)
  const deployments =
    '#/' + (serviceId ? servicePath(serviceId, 'Deployments') : operationsPath('deployments', query))
  const team = serviceId ? '' : (params.get('team') ?? '')
  const service = serviceId ?? params.get('service') ?? ''
  const { from, to, days } = insightView('metrics', query, today)
  const [metric, choose] = useState<(typeof metrics)[number]>('Frequency')
  const selected = metrics.indexOf(metric)
  const panelId = useId()
  const [all, expand] = useState(false)
  const { reveal, interactiveRow, update } = useControlMotion()
  function change(fields: Record<string, string>) {
    expand(false)
    for (const [key, value] of Object.entries(fields))
      if (value) params.set(key, value)
      else params.delete(key)
    go(serviceId ? servicePath(serviceId, 'DORA metrics', params.toString()) : 'metrics?' + params)
  }
  const start = moveDay(from, -days)
  const current = dora(c, from, days, team, service)
  const previous = dora(c, start, days, team, service)
  const evidence = current.evidence.filter(
    (e) => [true, e.lead != null, e.failed, e.recovery != null, e.rework][selected],
  )
  const series = trend(current.evidence, from, days, selected)
  const value = current.values[selected]
  const before = previous.values[selected]
  const diff = value != null && before != null ? value - before : 0
  const Direction = diff ? (diff > 0 ? ArrowUpRight : ArrowDownRight) : Minus
  const improved = diff ? (selected === 0 ? diff > 0 : diff < 0) : undefined
  const total = current.denominators[selected]
  const base = total + (selected === 3 ? ' failure' : ' deployment') + (total === 1 ? '' : 's')
  const count =
    selected === 0 ? base + ' in ' + days + (days === 1 ? ' day' : ' days') : evidence.length + ' of ' + base
  useReadingView({
    page: serviceId ? 'services' : 'metrics',
    layout: 'DORA · ' + metric,
    rows: evidence.map((e) => e.row),
    filters: [team && 'Team: ' + team, service && 'Service: ' + c.name(service)].filter(Boolean),
    summary: {
      from,
      to,
      days,
      metric: definitions[selected][0],
      value: formatMetric(selected, value),
      previous: formatMetric(selected, before),
      count,
    },
  })
  const data = selected === 1 ? series.data.map((p) => ({ date: p.date, value: p.value / 60 })) : series.data
  const unit = selected === 0 ? '' : selected === 1 ? 'h' : series.unit
  return (
    <motion.div className="ops" {...reveal}>
      <div className="line ops-line">
        <div>
          {serviceId ? <h2>DORA metrics</h2> : <h1>DORA metrics</h1>}
          <p>
            Production · {from} – {to} · compared with {start} – {moveDay(from, -1)}
          </p>
        </div>
        {!serviceId && (
          <Anchor className="pill end" href={deployments}>
            <TwoToneIcon {...workspaceGlyphs.deployments} size="auto" />
            Deployments
          </Anchor>
        )}
      </div>
      <div className="line ops-line ops-filters">
        {!serviceId && (
          <Scope c={c} team={team} service={service} change={(team, service) => change({ team, service })} />
        )}
        <Switcher
          className="dora-period"
          label="Period"
          options={['7 days', '30 days', '90 days', 'Custom'] as const}
          value={
            params.has('from') || ![7, 30, 90].includes(days)
              ? 'Custom'
              : days === 7
                ? '7 days'
                : days === 90
                  ? '90 days'
                  : '30 days'
          }
          onChange={(v) =>
            change(v === 'Custom' ? { days: '', from, to } : { days: v.split(' ')[0], from: '', to: '' })
          }
        />
        {params.has('from') && (
          <>
            <DatePicker label="From" value={from} max={to} required onChange={(from) => change({ from })} />
            <DatePicker
              label="Through"
              value={to}
              min={from}
              max={today}
              required
              onChange={(to) => change({ to })}
            />
          </>
        )}
      </div>
      <Switcher
        label="DORA metric"
        options={metrics}
        value={metric}
        panelId={panelId}
        className="dora-metrics"
        icon={(option) => <TwoToneIcon {...icons[option]} size={16} />}
        onChange={(next) => {
          choose(next)
          expand(false)
        }}
      />
      <div id={panelId} role="tabpanel" aria-label={definitions[selected][0]}>
        {!current.evidence.length ? (
          <EmptyState variant="card">
            <TwoToneIcon {...workspaceGlyphs.deployments} size="auto" />
            <h2>No production deployments in this period</h2>
            <p>Choose another period or record a production deployment. Pipeline failures are excluded.</p>
            <Anchor className="pill" href={c.services.length ? deployments : '#/services'}>
              {c.services.length ? 'View deployments' : 'Service catalog'}
            </Anchor>
          </EmptyState>
        ) : (
          <motion.div {...update} key={metric} className="dora-results">
            <Panel className="dora-chart">
              <div aria-live="polite" aria-atomic="true">
                <h2>{definitions[selected][0]}</h2>
                <strong className="dora-number">
                  {selected === 0 && value != null ? (
                    <>
                      {Number(value.toFixed(2))} <small>/ week</small>
                    </>
                  ) : (
                    formatMetric(selected, value)
                  )}
                </strong>
                <div className="line dora-comparison" data-improved={improved}>
                  <Direction />
                  {before == null
                    ? 'No previous data'
                    : 'vs ' + formatMetric(selected, before) + ' in the previous period'}
                </div>
                <p>{count}</p>
              </div>
              <div className="dora-plot">
                <small>
                  {plotLabels[selected]} · {series.step === 1 ? 'Daily' : series.step + '-day periods'}
                </small>
                {data.length ? (
                  <TrendChart
                    flat
                    label={plotLabels[selected]}
                    unit={unit}
                    data={data}
                    bounds={[0, Math.max(1, Math.ceil(Math.max(...data.map((p) => p.value))))]}
                  />
                ) : (
                  <EmptyState variant="inline">No observations for this metric</EmptyState>
                )}
              </div>
            </Panel>
            <div className="ops-evidence">
              <h2>
                {sections[selected]} <small>{evidence.length}</small>
              </h2>
              <p>{definitions[selected][1]}</p>
              {!evidence.length && <p>No qualifying records for this metric.</p>}
              {evidence.slice(0, all ? undefined : 10).map((e) => {
                const d = e.row.deployment
                const links = selected === 4 && d.fixes ? [c.byId.get(d.fixes)!] : e.linked
                return (
                  <div key={e.row.id} className="line ops-proof">
                    <MotionButton {...interactiveRow} className="line" onClick={() => open(e.row)}>
                      <strong>{e.row.title}</strong>
                      <span className="clip">{c.name(d.serviceId)}</span>
                      <small className="end">{timestamp(d.at)}</small>
                    </MotionButton>
                    {!!links.length && (
                      <div className="ops-related">
                        {links.map((i) => (
                          <Tooltip
                            key={i.id}
                            variant="quiet"
                            hint={i.title}
                            className="clip"
                            onClick={() => open(i)}
                          >
                            {i.title}
                          </Tooltip>
                        ))}
                      </div>
                    )}
                    <span>
                      {selected === 4
                        ? 'Rework'
                        : selected === 1
                          ? duration(e.lead!)
                          : selected === 3
                            ? duration(e.recovery!)
                            : e.failed
                              ? 'Failed change'
                              : e.rework
                                ? 'Rework'
                                : d.outcome}
                    </span>
                  </div>
                )
              })}
              {evidence.length > 10 && (
                <Button variant="quiet" onClick={() => expand(!all)}>
                  {all ? 'Show fewer' : 'View all ' + evidence.length + ' deployments'}
                </Button>
              )}
            </div>
          </motion.div>
        )}
      </div>
    </motion.div>
  )
}
