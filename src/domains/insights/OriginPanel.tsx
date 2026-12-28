import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, ArrowUpRight } from 'lucide-react'
import {
  Anchor,
  Button,
  Popover,
  SankeyChart,
  Select,
  Switcher,
  flowSelection,
  sankeyLayout,
} from '../../design-system'
import { moveDay } from '../../design-system/dates'
import type { RecordItem } from '../../workspace'
import { duration, timestamp } from '../operations/domain'
import { example } from '../workspace/repository'
import { shortDay } from './activitySeries'
import { ref } from './flowTypes'
import { incidentOrigins, originPaths, type Origin } from './incidentOrigins'
import type { qualityCost } from './qualityCost'
import type { InsightProps } from './Summary'
import type { useFlow } from './useFlow'
import './incidentOrigins.css'

type Props = {
  view: InsightProps
  quality: ReturnType<typeof qualityCost>
  source: ReturnType<typeof useFlow>
}

function Trace({ origin, view }: { origin: Origin; view: InsightProps }) {
  const { row, cause, pull, linked, patches, follow, gap, elapsed } = origin
  const pr = pull && (linked.some((t) => t.title === pull.title) ? ref(pull) : ref(pull) + ' · ' + pull.title)
  const record = (label: string, item: RecordItem) => (
    <Button key={item.id} className="io-link" variant="quiet" onClick={() => view.open(item)}>
      <small>{label}</small>
      <span>{item.title}</span>
      <small>
        {item.incident
          ? timestamp(item.incident.at)
          : item.deployment
            ? [item.deployment.revision, timestamp(item.deployment.at), item.deployment.outcome]
                .filter(Boolean)
                .join(' · ')
            : item.status}
      </small>
    </Button>
  )
  return (
    <div className="io-trace">
      {linked.map((task) => record('Linked task', task))}
      {pull && (
        <div className="io-link">
          <small>PR</small>
          {example ? (
            <span>{pr}</span>
          ) : (
            <Anchor
              target="_blank"
              rel="noreferrer"
              href={'https://github.com/' + pull.repo + '/pull/' + pull.number}
            >
              {pr} <ArrowUpRight />
            </Anchor>
          )}
          <small>Merged {timestamp(pull.merged! * 1000)}</small>
        </div>
      )}
      {cause && record('Deployment', cause)}
      {record('Incident', row)}
      {patches.map((release) => record('Fix deployment', release))}
      {follow.map((task) => record('Follow-up', task))}
      <div className="line io-foot">
        <small>
          {elapsed == null ? 'Still open' : 'Resolved in ' + duration(elapsed)}
          {gap && ' · ' + gap}
        </small>
        <Button variant="quiet" className="end" onClick={() => view.edit(row)}>
          Edit incident
        </Button>
      </div>
    </div>
  )
}

export function IncidentOrigins({ view, quality, source }: Props) {
  const [period, setPeriod] = useState('Current')
  const [service, setService] = useState('')
  const [selection, select] = useState('')
  const [expanded, expand] = useState('')
  const [limit, show] = useState(8)
  const now = view.now.getTime()
  const { ops, current, previous } = quality
  const { pulls, enabled, stale } = source
  const periodRows = (period === 'Current' ? current : previous).incidents
  const services = new Map(
    [...current.incidents, ...previous.incidents].map((r) => [
      r.incident.serviceId,
      ops.name(r.incident.serviceId) ?? 'Unavailable service',
    ]),
  )
  const rows = useMemo(
    () =>
      incidentOrigins(ops, periodRows, pulls, now).filter(
        (o) => !service || o.row.incident.serviceId === service,
      ),
    [ops, periodRows, pulls, now, service],
  )
  const layout = useMemo(() => sankeyLayout(originPaths(rows)), [rows])
  const selected = flowSelection(layout, selection)
  const ids = new Set(selected?.ids)
  const matching = selected ? rows.filter((o) => ids.has(o.row.id)) : rows
  const dates =
    period === 'Current' ? [view.from, view.to] : [moveDay(view.from, -view.days), moveDay(view.from, -1)]
  function pick(key: string) {
    select(key)
    expand('')
    show(8)
  }
  return (
    <div className="io-origins">
      <div className="line io-options">
        <Select
          label="Incident service"
          value={service}
          options={[
            { value: '', label: 'All services' },
            ...Array.from(services, ([value, label]) => ({ value, label })),
          ]}
          onChange={(id) => {
            setService(id)
            pick('')
          }}
        />
        <small>Production · {dates.map(shortDay).join(' – ')}</small>
        {!!rows.length && (
          <Popover
            label="Incident coverage"
            className="quiet"
            trigger={
              <>
                {rows.length} {rows.length === 1 ? 'incident' : 'incidents'} <ChevronDown />
              </>
            }
          >
            {() => (
              <div className="ia-help">
                <h2>Linked incidents</h2>
                <p>
                  Deployment · {rows.filter((o) => o.cause).length} of {rows.length}
                </p>
                <p>
                  Pull request · {rows.filter((o) => o.pull).length} of {rows.length}
                </p>
                <p>
                  Task · {rows.filter((o) => o.linked.length).length} of {rows.length}
                </p>
              </div>
            )}
          </Popover>
        )}
        <Switcher
          fit
          label="Incident period"
          className="end"
          options={['Current', 'Previous']}
          value={period}
          onChange={(p) => {
            setPeriod(p)
            pick('')
          }}
        />
      </div>
      {!enabled ? (
        <p>
          <Anchor href="#/integrations">Connect GitHub to match PRs</Anchor>
        </p>
      ) : (
        stale && <p role="status">GitHub sync is stale or paused. Some merges may be missing.</p>
      )}
      {rows.length ? (
        <>
          <div className="io-chart">
            <SankeyChart
              label="Incident origins"
              headings={['Service', 'Furthest link', 'Outcome']}
              layout={layout}
              selected={selected?.key ?? ''}
              onSelect={pick}
            />
          </div>
          {selected && (
            <div className="line io-options">
              <strong>
                {selected.label} · {matching.length}
              </strong>
              <Button className="end" variant="quiet" onClick={() => pick('')}>
                Clear selection
              </Button>
            </div>
          )}
          {matching.slice(0, limit).map((o) => (
            <div className="io-origin" key={o.row.id}>
              <Button
                className="io-toggle"
                aria-expanded={expanded === o.row.id}
                onClick={() => expand(expanded === o.row.id ? '' : o.row.id)}
              >
                {expanded === o.row.id ? <ChevronDown /> : <ChevronRight />}
                <span>
                  {o.row.title}
                  <small>
                    {o.service} · {o.row.incident.severity}
                  </small>
                </span>
                <span>{o.state}</span>
              </Button>
              {expanded === o.row.id && <Trace origin={o} view={view} />}
            </div>
          ))}
          {matching.length > limit && (
            <Button variant="quiet" onClick={() => show(limit + 12)}>
              Show more ({matching.length - limit})
            </Button>
          )}
        </>
      ) : (
        <p>No production incidents in this period.</p>
      )}
    </div>
  )
}
