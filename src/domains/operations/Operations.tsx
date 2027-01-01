import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { incidentGraphLink } from './infrastructureScope'
import { InfrastructureWatch } from './Investigation'
import { useReadingView } from '../../readingView'
import { isContributor } from '../workspace/identity'
import { useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { Activity, ChevronRight } from 'lucide-react'
import {
  LoadingIndicator,
  Anchor,
  Button,
  DatePicker,
  Select,
  EmptyState,
  SearchField,
} from '../../design-system/primitives'
import { useControlMotion } from '../../design-system/motion'
import { Metrics } from '../../design-system/Metrics'
import { Rows, type List } from './Rows'
import { deploymentPeriod, operationsPath, releaseSummary } from './deployments'
import type { SummaryProps } from '../contracts'
import { example } from '../workspace/repository'
import { catalog, state, type Catalog } from './catalog'
import { environments, eventTime, serviceId, timestamp } from './domain'
import { options } from './Fields'
import { AlertFeed } from './AlertFeed'
import './operations.css'
import './releases.css'

export function Scope({
  c,
  team,
  service,
  change,
}: {
  c: Catalog
  team: string
  service: string
  change: (team: string, service: string) => void
}) {
  return (
    <>
      <Select<string>
        label="Team"
        value={team}
        options={[{ label: 'All teams', value: '' }, ...options(c.teams)]}
        onChange={(t) => change(t, '')}
      />
      <Select<string>
        label="Service"
        value={service}
        options={[
          { label: 'All services', value: '' },
          ...c.services
            .filter((s) => !team || c.team(s) === team)
            .map((s) => ({ label: s.title, value: s.id })),
        ]}
        onChange={(s) => change(team, s)}
      />
    </>
  )
}
type Props = SummaryProps & { loadSamples: () => Promise<void>; now: number; deploymentQuery?: string }
export function Operations({
  items,
  page: route,
  open,
  create,
  loadSamples,
  now,
  today,
  go,
  deploymentQuery = '',
}: Props) {
  const c = useMemo(() => catalog(items, now), [items, now])
  const page = route as List
  const inspect: SummaryProps['open'] = (row) => {
    if (row.incident && c.byId.get(row.incident.serviceId)?.service)
      location.hash = isContributor
        ? '#/knowledge?incident=' + encodeURIComponent(row.id)
        : incidentGraphLink(row.id, undefined, row.incident.environment)
    else open(row)
  }
  const releases = page === 'deployments'
  const params = new URLSearchParams(deploymentQuery)
  const period = deploymentPeriod(deploymentQuery, today, c)
  const change = (patch: Record<string, string>) => go(operationsPath('deployments', deploymentQuery, patch))
  const metrics = operationsPath(
    'metrics',
    deploymentQuery,
    period.all ? { days: '', from: period.from, to: period.to } : {},
  )
  const [query, search] = useState('')
  const [local, setLocal] = useState({ team: '', service: '', status: '', environment: '' })
  const {
    team,
    service,
    status: filter,
    environment,
  } = releases
    ? {
        team: params.get('team') ?? '',
        service: params.get('service') ?? '',
        status: params.get('status') ?? '',
        environment: params.get('environment') ?? '',
      }
    : local
  const apply = (patch: Partial<typeof local>) =>
    releases ? change(patch) : setLocal({ ...local, ...patch })
  const [loading, wait] = useState(false)
  const [error, fail] = useState('')
  const source = c[page]
  const states = Array.from(new Set(source.map((r) => state(r, c))))
  const rows = source.filter(
    (r) =>
      (!releases || period.includes(eventTime(r))) &&
      (!team || team === c.team(r)) &&
      (!service || serviceId(r) === service) &&
      (!environment || (r.incident ?? r.deployment)?.environment === environment) &&
      (!filter || filter === state(r, c)) &&
      [
        r.title,
        r.body,
        r.service?.tier,
        c.team(r),
        c.name(r.owner),
        c.name(serviceId(r)),
        r.deployment?.revision,
        r.incident?.severity,
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const summary = releases ? releaseSummary(rows, c, period.days, environment) : undefined
  const { reveal } = useControlMotion()
  useReadingView({
    page,
    layout: 'List',
    rows,
    summary,
    filters: [
      releases ? period.from + ' – ' + period.to : '',
      query && 'Search: ' + query,
      team && 'Team: ' + team,
      service && 'Service: ' + c.name(service),
      environment,
      filter,
    ].filter(Boolean),
  })
  const active = c.incidents.filter((r) => state(r, c) === 'Open')
  const highlighted = rows.find((r) => r.incident && state(r, c) === 'Open')
  const services = new Set(rows.map(serviceId)).size
  const title = page === 'services' ? 'Service catalog' : page === 'deployments' ? 'Deployments' : 'Incidents'
  const subtitle =
    page === 'services'
      ? c.teams.length +
        (c.teams.length === 1 ? ' team · ' : ' teams · ') +
        c.open.size +
        (c.open.size === 1 ? ' service' : ' services') +
        ' with open production incidents'
      : summary
        ? summary.releases +
          ' ' +
          (environment || 'Production').toLowerCase() +
          (summary.releases === 1 ? ' release · ' : ' releases · ') +
          services +
          (services === 1 ? ' service' : ' services')
        : active.length +
          ' open · ' +
          c.incidents.filter((r) => state(r, c) === 'Resolved').length +
          ' resolved'
  return (
    <motion.div className="ops" {...reveal}>
      <div className="line ops-line">
        <div className={releases ? 'release-title' : undefined}>
          <h1>
            {title}{' '}
            <small>
              {releases && rows.length !== source.length
                ? rows.length + ' of ' + source.length
                : source.length}
            </small>
          </h1>
          <p>{subtitle}</p>
        </div>
        {releases && c.services.length > 0 && (
          <div className="line end release-period">
            <Select<string>
              label="Deployment period"
              value={period.label}
              options={options(['7 days', '30 days', '90 days', 'All dates', 'Custom'])}
              onChange={(v) =>
                change(
                  v === 'Custom'
                    ? { days: '', from: period.from, to: period.to }
                    : { days: v === 'All dates' ? 'all' : v.split(' ')[0], from: '', to: '' },
                )
              }
            />
          </div>
        )}
        {releases && c.services.length > 0 && (
          <Anchor className="pill" href="#/services">
            <TwoToneIcon {...workspaceGlyphs.services} size={16} /> Service catalog
          </Anchor>
        )}
        <Anchor className={releases && c.services.length ? 'pill' : 'pill end'} href={'#/' + metrics}>
          <TwoToneIcon {...workspaceGlyphs.metrics} size={16} />
          DORA metrics
        </Anchor>
      </div>
      {!c.services.length ? (
        <EmptyState variant="card">
          <TwoToneIcon {...workspaceGlyphs.services} size={32} />
          <h2>Register your first service</h2>
          <p>Add its team and owner, then track releases and incidents here.</p>
          <div className="line">
            <Button variant="primary" onClick={() => create('service')}>
              Add service
            </Button>
            {example ? (
              <Button
                variant="pill"
                aria-busy={loading}
                aria-label={loading ? 'Loading example services' : undefined}
                disabled={loading}
                onClick={async () => {
                  wait(true)
                  try {
                    await loadSamples()
                  } catch (e) {
                    fail((e as Error).message)
                  } finally {
                    wait(false)
                  }
                }}
              >
                {loading ? <LoadingIndicator /> : 'Load example services'}
              </Button>
            ) : (
              <Anchor
                className="pill"
                href={isContributor ? '/?example&role=ic#/services' : '/?example#/services'}
              >
                Explore example
              </Anchor>
            )}
          </div>
          {error && <p role="alert">{error}</p>}
        </EmptyState>
      ) : (
        <>
          {releases && period.label === 'Custom' && (
            <div className="line ops-line end">
              <DatePicker
                label="From"
                value={period.from}
                max={period.to}
                required
                onChange={(from) => change({ from })}
              />
              <DatePicker
                label="Through"
                value={period.to}
                min={period.from}
                max={today}
                required
                onChange={(to) => change({ to })}
              />
            </div>
          )}
          {summary && source.length > 0 && (
            <Metrics
              items={[
                { id: 'frequency', label: 'Deployment frequency', value: summary.frequency, unit: ' / week' },
                { id: 'failures', label: 'Failed changes', value: summary.failures },
                { id: 'rollbacks', label: 'Rollbacks', value: summary.rollbacks },
                { id: 'unresolved', label: 'Unresolved failures', value: summary.unresolved },
              ]}
            />
          )}
          {page === 'incidents' && <InfrastructureWatch items={items} now={now} />}
          {page === 'incidents' && <AlertFeed items={items} create={create} />}
          {page === 'incidents' && highlighted?.incident && (
            <Button className="line ops-alert" onClick={() => inspect(highlighted)}>
              <Activity />
              {highlighted.incident.severity} · {highlighted.title}
              <span className="end">Started {timestamp(highlighted.incident.at)}</span>
              <ChevronRight />
            </Button>
          )}
          <div className="line ops-line ops-filters">
            <SearchField
              label={'Search ' + page}
              placeholder={'Search ' + page + '…'}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {page === 'services' ? (
              <Select<string>
                label="Team"
                value={team}
                options={[{ label: 'All teams', value: '' }, ...options(c.teams)]}
                onChange={(team) => apply({ team })}
              />
            ) : (
              <>
                <Scope
                  c={c}
                  team={team}
                  service={service}
                  change={(team, service) => apply({ team, service })}
                />
                <Select<string>
                  label="Environment"
                  value={environment}
                  options={[{ label: 'All environments', value: '' }, ...options(environments)]}
                  onChange={(environment) => apply({ environment })}
                />
              </>
            )}
            <Select<string>
              label="Status"
              value={filter}
              options={[{ label: 'All statuses', value: '' }, ...options(states)]}
              onChange={(status) => apply({ status })}
            />
            {(filter || query || team || service || environment) && (
              <Button
                variant="quiet"
                onClick={() => {
                  search('')
                  apply({ team: '', service: '', status: '', environment: '' })
                }}
              >
                Clear
              </Button>
            )}
          </div>
          {source.length ? (
            <Rows {...{ page, rows, c }} open={inspect} />
          ) : (
            <EmptyState variant="card">
              <TwoToneIcon {...workspaceGlyphs[page]} size={32} />
              <h2>No {page} recorded</h2>
              <Button variant="pill" onClick={() => create(page === 'incidents' ? 'incident' : 'deployment')}>
                Record {page === 'incidents' ? 'incident' : 'deployment'}
              </Button>
            </EmptyState>
          )}
        </>
      )}
    </motion.div>
  )
}
